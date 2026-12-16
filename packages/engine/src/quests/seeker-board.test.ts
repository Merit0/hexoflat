import { expect, it } from 'vitest';
import { coordinateKey } from '../utils/hex-utils';
import { testGame } from '../world/game-boards-test-setup';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { emptyInventoryState } from '../inventory/inventory-state';
import { HERO, savedTokens, seekerProgress } from './seeker-test-setup';
import { generatedEntrance, questAtChest, requireQuestDoc } from './seeker-entrance-setup';
import { executeQuestRunCommand, parseQuestRunDoc } from './seeker-commands';
import { projectQuestRunDoc } from './projection';
import { loadSeekerBoard, saveSeekerBoard } from './seeker-board';
import { heroTileOn } from '../world/hero-presence-test-setup';
import { journeyOf, journeyTop } from '../world/journey';
import { tokenAtHex, tokensOnBoard } from '../world/token-commands';

it.skip('REQ-JR-12 the Seeker actor, presence and journey agree after entry and a step on a reloaded board', () => {
  const seed = 'same-seed';
  const mapId = 'seeker:audit';
  const entrance = generatedEntrance(seed);
  const game = testGame();
  const config = { newSeed: () => seed, newBoardId: () => mapId };
  const entered = requireQuestDoc(
    executeQuestRunCommand({
      ...config,
      progress: seekerProgress('seeker-1'),
      command: { type: 'QUEST_ENTER', payload: { heroId: HERO, questId: 'seeker-1' } },
      doc: null,
      entrance,
      game,
    }),
  );
  const reloaded = testGame();
  const [hex] = entered.doc.run.trail;
  const stepped = requireQuestDoc(
    executeQuestRunCommand({
      ...config,
      progress: entered.progress,
      doc: parseQuestRunDoc(JSON.stringify(entered.doc)),
      command: { type: 'QUEST_STEP', payload: { heroId: HERO, hex } },
      entrance: null,
      game: reloaded,
    }),
  );

  for (const [state, registry, coordinates] of [
    [entered, game, entrance.start],
    [stepped, reloaded, hex],
  ] as const) {
    expect(registry.placedOn(HERO)).toBe(mapId);
    expect(heroTileOn(registry.boardOf(mapId)!, HERO)?.coordinates).toEqual(coordinates);
    expect(state.progress.presence).toEqual({ locationKey: 'silesia', mapId, coordinates });
    expect(journeyTop(journeyOf(state.progress))).toEqual({
      board: 'silesia',
      mapId,
      cell: coordinates,
      owner: 'VISIT',
    });
  }
});

it('REQ-SAVE-02 the current srv-quest document survives loading and re-saving the visit', () => {
  const { doc } = questAtChest('seeker-current-document');
  const stored = JSON.parse(JSON.stringify(doc)) as unknown;
  const loaded = parseQuestRunDoc(JSON.stringify(stored));
  const { tokenMap } = loadSeekerBoard(loaded.board, loaded.run.seed, testGame());
  const saved = { ...loaded, board: saveSeekerBoard(loaded.board, tokenMap) };
  expect(JSON.parse(JSON.stringify(saved))).toEqual(stored);
});

it.each([
  ['no version', undefined],
  ['version 1', 1],
])(
  'REQ-SAVE-27 an srv-quest with %s and the old run shape is an unsupported format',
  (_, version) => {
    const { doc } = questAtChest('seeker-old-document');
    const current = JSON.parse(JSON.stringify(doc)) as Record<string, unknown>;
    delete current.version;
    const run = current.run as { chest: object; collect: object | null };
    const old = {
      ...current,
      ...(version === undefined ? {} : { version }),
      run: {
        ...run,
        chest: { ...run.chest, container: { status: 'full' } },
        collect: { hero: { columnIndex: 1, rowIndex: 1 }, ground: [], seen: [] },
      },
    };
    expect(() => parseQuestRunDoc(JSON.stringify(old))).toThrow(
      expect.objectContaining({ code: 'SAVE_FORMAT_UNSUPPORTED' }),
    );
  },
);

it('REQ-SAVE-27 a current srv-quest whose run still holds ground loot is a damaged document', () => {
  const { doc } = questAtChest('seeker-ground-document');
  const stored = JSON.parse(JSON.stringify(doc)) as { run: Record<string, unknown> };
  const damaged = {
    ...stored,
    run: {
      ...stored.run,
      collect: { hero: { columnIndex: 1, rowIndex: 1 }, ground: [], seen: [] },
    },
  };
  expect(() => parseQuestRunDoc(JSON.stringify(damaged))).toThrow(
    expect.objectContaining({ code: 'SAVE_DOCUMENT_INVALID' }),
  );
  expect(stored).toMatchObject({ version: 3 });
});

it('REQ-SAVE-29 an srv-quest version 2 with board tokens is an unsupported format', () => {
  const { doc } = questAtChest('seeker-token-document');
  const stored = JSON.parse(JSON.stringify(doc)) as { board: { board: object } };
  const old = {
    ...stored,
    version: 2,
    board: { ...stored.board, board: { ...stored.board.board, tokens: [] } },
  };
  expect(() => parseQuestRunDoc(JSON.stringify(old))).toThrow(
    expect.objectContaining({ code: 'SAVE_FORMAT_UNSUPPORTED' }),
  );
});

it.skip('REQ-ID-05 Seeker board instances with the same seed use distinct ids in one game registry', () => {
  const game = testGame();
  const entrance = generatedEntrance('same-seed');
  const enter = (mapId: string) =>
    requireQuestDoc(
      executeQuestRunCommand({
        progress: seekerProgress('seeker-1'),
        command: { type: 'QUEST_ENTER', payload: { heroId: HERO, questId: 'seeker-1' } },
        doc: null,
        entrance,
        game,
        newSeed: () => 'same-seed',
        newBoardId: () => mapId,
      }),
    );
  const first = enter('seeker:first');
  const second = enter('seeker:second');
  for (const { doc } of [first, second]) {
    const { mapId } = doc.board;
    const doorId = `${mapId}:${coordinateKey(entrance.field.exit)}`;
    const map = game.boardOf(mapId)!;
    expect([map.width, map.height]).toEqual([18, 17]);
    expect(tokensOnBoard(map).map(({ id }) => id)).toEqual([doorId]);
    expect(game.tokenById(doorId)).toBe(tokenAtHex(map, entrance.field.exit));
    expect(game.tokenById(doorId)?.hexobjectKey).toBe(HEXOBJECT_KEYS.CAMPING_ENTRANCE);
    expect(projectQuestRunDoc(doc).board?.mapId).toBe(mapId);
  }
});

it.skip('REQ-ID-05 reload keeps the chest id and opening and pickup change registered tokens', () => {
  const state = questAtChest('seeker-registered-loot');
  const doc = parseQuestRunDoc(JSON.stringify(state.doc));
  const { mapId } = doc.board;
  const chestId = `${mapId}:t1`;
  const chest = savedTokens(doc).find(({ key }) => key === HEXOBJECT_KEYS.CHEST)!;
  expect(chest.id).toBe(chestId);
  const game = testGame();
  const heroId = state.progress.knowledge.heroId;
  const opened = requireQuestDoc(
    executeQuestRunCommand({
      ...state,
      doc,
      game,
      entrance: null,
      inventory: emptyInventoryState(heroId),
      newSeed: () => 'unused',
      newBoardId: () => 'unused',
      command: { type: 'QUEST_OPEN_CHEST', payload: { heroId } },
    }),
  );
  expect(game.tokenById(chestId)?.container).toMatchObject({ status: 'empty' });
  expect(game.tokenEvents.peek().find(({ type }) => type === 'TOKEN_STATE_CHANGED')).toMatchObject({
    payload: { tokenId: chestId, boardId: mapId },
  });
  expect(game.placedOn(heroId)).toBe(mapId);
  expect(heroTileOn(game.boardOf(mapId)!, heroId)?.coordinates).toEqual(chest.at);
  const [picked] = projectQuestRunDoc(opened.doc).collect!.ground;
  const tokenId = `${mapId}:t2`;
  expect(tokenAtHex(game.boardOf(mapId)!, picked.hex)?.id).toBe(tokenId);
  expect(opened.doc.run.collect).not.toHaveProperty('ground');
  const after = requireQuestDoc(
    executeQuestRunCommand({
      ...opened,
      game,
      entrance: null,
      newSeed: () => 'unused',
      newBoardId: () => 'unused',
      command: { type: 'QUEST_PICKUP', payload: { heroId, hex: picked.hex } },
    }),
  );
  expect(game.tokenById(tokenId)).toBeNull();
  expect(after.doc.board.nextTokenSerial).toBe(opened.doc.board.nextTokenSerial);
});
