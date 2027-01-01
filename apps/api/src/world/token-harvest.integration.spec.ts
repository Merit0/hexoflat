import { randomUUID } from 'node:crypto';
import { describe, expect, inject, it, vi } from 'vitest';
import type * as BackPools from '@hexoflat/engine/content/back-pools.content';
import type * as ContentMap from '@hexoflat/engine/content/content-map';
import {
  CAVE_BOULDER,
  HOLLOW_TREE,
  PINE,
} from '@hexoflat/engine/token-interaction/harvest-content-test-setup';
import { parseCoordinateKey } from '@hexoflat/engine/utils/hex-utils';
import { writeOutcome } from '@hexoflat/engine/world/back-outcome-test-setup';
import {
  COIN_BOULDER,
  EMPTY,
  HOLLOW_BOULDER,
  shows,
} from '@hexoflat/engine/world/back-pool-test-setup';
import type * as EnabledTokenKinds from '@hexoflat/engine/world/enabled-token-kinds';
import { croupierOf } from '@hexoflat/engine/world/game-boards';
import { tokenCellOf, tokenOnBoard, tokensOnBoard } from '@hexoflat/engine/world/token-commands';
import { readServerDocument } from '../expedition/expedition-store';
import { BESIDE, CELL, harvestPlay, TREE, type Spot } from './harvest-play-kit';
import { readStoredWorld, storeHeroOn } from './world-test-support';

vi.mock('@hexoflat/engine/content/content-map', async (importOriginal) => {
  const original = await importOriginal<typeof ContentMap>();
  const { contentWithHarvest } =
    await import('@hexoflat/engine/token-interaction/harvest-content-test-setup');
  return { ...original, CONTENT: contentWithHarvest(original.CONTENT) };
});
vi.mock('@hexoflat/engine/content/back-pools.content', async (importOriginal) => {
  const { TEST_POOLS } = await import('@hexoflat/engine/world/back-pool-test-setup');
  return { ...(await importOriginal<typeof BackPools>()), BACK_POOLS: TEST_POOLS };
});
vi.mock('@hexoflat/engine/world/enabled-token-kinds', async (importOriginal) => {
  const { kindsWithHarvest } =
    await import('@hexoflat/engine/token-interaction/harvest-content-test-setup');
  return kindsWithHarvest(await importOriginal<typeof EnabledTokenKinds>());
});

const CAMP: Spot = { location: 'camping', cell: '7:6', beside: '7:5' };
const BESIDE_TREE = '4:5';
const SCHEME = { construction: { delveProfileId: 'silesia-cave-north' } };

describe.skipIf(!inject('dbAvailable'))('REQ-RT-014 a harvest in play (real Postgres)', () => {
  const {
    kit,
    stateOf,
    willOf,
    boardOf,
    emptyHands,
    setWill,
    lay,
    heroBeside,
    heroAtPile,
    act,
    mine,
    cut,
    served,
    at,
    touchedTokens,
    harvestsIn,
    amountOf,
    tripToCamp,
  } = harvestPlay();

  it('REQ-RT-011 REQ-RT-018 five boulders: one MINE, one TAKE, four boulders after a reload', async () => {
    const { player, ids, top } = await heroAtPile(COIN_BOULDER, 5);
    const will = await willOf(player);

    const mined = await mine(player, top);

    expect(mined).toMatchObject({ result: 'applied' });
    expect(await willOf(player)).toBe(will - 2);
    const stack = at(touchedTokens(mined), CELL);
    expect(stack.map(({ id }) => id)).toEqual(ids);
    expect(stack.at(-1)).toMatchObject({ kind: COIN_BOULDER, face: 'BACK', activeKind: 'coins' });
    expect(stack.at(-1)?.options.map(({ action }) => action)).not.toContain('MINE');
    expect(JSON.stringify(stack.slice(0, 4))).not.toMatch(/activeKind|outcome|coins/);
    expect((mined as { tokenEvents: unknown }).tokenEvents).toMatchObject([
      { type: 'TOKEN_STATE_CHANGED', payload: { tokenId: top } },
    ]);
    expect(await amountOf(player, 'coins')).toBe(0);
    expect(await mine(player, ids[3])).toMatchObject({ code: 'TOKEN_COVERED' });

    await emptyHands(player);
    const taken = await act(player, { targetId: top, action: 'TAKE' });

    expect(taken).toMatchObject({ result: 'applied' });
    expect(await amountOf(player, 'coins')).toBe(1);
    const left = at(await served(player), CELL);
    expect(left.map(({ id, face }) => [id, face])).toEqual(
      ids.slice(0, 4).map((id) => [id, 'FRONT']),
    );
  });

  it('REQ-RT-010 REQ-RT-018 an empty boulder goes, the answer names it and offers the next', async () => {
    const { player, ids, top } = await heroAtPile(HOLLOW_BOULDER, 5);
    const will = await willOf(player);

    const mined = await mine(player, top);

    expect(harvestsIn(mined)).toMatchObject([{ payload: { tokenId: top, outcome: EMPTY } }]);
    expect((mined as { tokenEvents: unknown }).tokenEvents).toMatchObject([
      { type: 'TOKEN_REMOVED', payload: { tokenId: top } },
    ]);
    const stack = at(touchedTokens(mined), CELL);
    expect(stack.map(({ id }) => id)).toEqual(ids.slice(0, 4));
    expect(stack.at(-1)?.options).toEqual([{ toolId: player.pickaxe, action: 'MINE' }]);
    expect(await willOf(player)).toBe(will - 2);
    expect(await amountOf(player, 'coins')).toBe(0);
    expect(at(await served(player), CELL)).toEqual(stack);
  });

  it('REQ-RT-012 a repeated command answers from the journal and charges nothing', async () => {
    const { player, ids, top } = await heroAtPile(HOLLOW_BOULDER, 3);
    const command = {
      commandId: randomUUID(),
      expectedRevision: (await stateOf(player)).progress!.revision,
    };
    const answers = await Promise.all([mine(player, top, command), mine(player, top, command)]);
    const saved = await stateOf(player);

    expect(answers.map(({ result }) => result)).toEqual(['applied', 'applied']);
    expect(answers.filter(({ replayed }) => replayed)).toHaveLength(1);
    expect(harvestsIn(answers[0])).toEqual(harvestsIn(answers[1]));
    expect(await mine(player, top, command)).toMatchObject({ replayed: true });
    expect(await mine(player, top)).toMatchObject({ result: 'rejected', code: 'HIDDEN' });
    expect(await mine(player, ids[1], { expectedRevision: 0 })).toMatchObject({
      result: 'conflict',
    });
    expect(await stateOf(player)).toEqual(saved);
    expect(at(await served(player), CELL).map(({ id }) => id)).toEqual(ids.slice(0, 2));
  });

  it('REQ-RT-004 REQ-RT-013 refusals write no board, Will or bag', async () => {
    const { player, ids, top } = await heroAtPile(COIN_BOULDER, 2);
    await setWill(player, 1);
    const before = [await stateOf(player), await served(player)];

    expect(await mine(player, top)).toMatchObject({ code: 'INSUFFICIENT_WILL' });
    expect(await mine(player, top, { toolId: player.axe })).toMatchObject({
      code: 'INVALID_ACTION',
    });
    expect(await mine(player, top, { toolId: 'none' })).toMatchObject({ code: 'INVALID_ACTION' });
    expect(await mine(player, ids[0])).toMatchObject({ code: 'TOKEN_COVERED' });
    const far = `${player.boardId}:${TREE}`;
    expect(await cut(player, far)).toMatchObject({ code: 'NOT_ADJACENT' });

    expect([await stateOf(player), await served(player)]).toEqual(before);
  });

  it.each([
    { kind: PINE, count: 1, action: 'CUT', tool: 'axe' },
    { kind: COIN_BOULDER, count: 5, action: 'MINE', tool: 'pickaxe' },
  ] as const)(
    'REQ-RT-042 REQ-RT-043 the camp offers no $action and refuses a direct one whole',
    async ({ kind, count, action, tool }) => {
      const { player, top } = await heroAtPile(kind, count, CAMP);
      const documents = () =>
        kit().db.transaction(async (tx) => [
          await readServerDocument(tx, player.expeditionId, 'srv-placement'),
          await readServerDocument(tx, player.expeditionId, 'srv-drawn-tokens'),
        ]);
      const before = [await stateOf(player), await documents(), await served(player)];
      const pile = at(await served(player), CAMP.cell);
      expect(pile).toHaveLength(count);
      expect(pile.flatMap(({ options }) => options)).toEqual([]);

      const refused = await act(player, { targetId: top, action, toolId: player[tool] });

      expect(refused).toMatchObject({ result: 'rejected', code: 'INVALID_ACTION' });
      expect(harvestsIn(refused as { events: { type: string }[] })).toEqual([]);
      expect([await stateOf(player), await documents(), await served(player)]).toEqual(before);
    },
  );

  it('REQ-RT-039 REQ-RT-041 REQ-RT-044 five MINE cost 10 Will and leave tool and save clean', async () => {
    const { player, ids } = await heroAtPile(HOLLOW_BOULDER, 5);
    const first = await stateOf(player);
    const will = await willOf(player);

    for (const id of [...ids].reverse())
      expect(await mine(player, id)).toMatchObject({ result: 'applied' });

    expect(await willOf(player)).toBe(will - 10);
    expect((await stateOf(player)).inventory).toEqual(first.inventory);
    const saved = await readServerDocument(kit().db, player.expeditionId, 'srv-placement');
    const sent = JSON.stringify([await stateOf(player), saved]);
    expect(sent).not.toMatch(/regrow|isAvailable|maxAmount|yields|durability|"resource":/);
  });

  it('REQ-RT-001 REQ-RT-014 a pine is cut for 1 Will and its item waits through a trip', async () => {
    const { player, top } = await heroAtPile(PINE, 1);
    const will = await willOf(player);
    expect(await cut(player, top)).toMatchObject({ result: 'applied' });
    expect(await willOf(player)).toBe(will - 1);
    expect(await cut(player, top)).toMatchObject({ code: 'INVALID_ACTION' });

    await tripToCamp(player);
    const board = await boardOf(player);
    expect(tokenOnBoard(board.map, top)?.twoSided).toEqual({
      activeFace: 'BACK',
      outcome: shows('coins'),
    });
    await storeHeroOn(kit().db, player, board, parseCoordinateKey(BESIDE));
    await emptyHands(player);

    expect(await act(player, { targetId: top, action: 'TAKE' })).toMatchObject({
      result: 'applied',
    });
    expect(await amountOf(player, 'coins')).toBe(1);
    expect(at(await served(player), CELL)).toEqual([]);
  });

  it('REQ-RT-010 REQ-RT-014 a drawn tree with an empty back stays away after a trip', async () => {
    const player = await heroBeside(BESIDE_TREE, (board) =>
      writeOutcome(board, `${board.map.id}:${TREE}`, EMPTY),
    );
    expect(await cut(player, `${player.boardId}:${TREE}`)).toMatchObject({ result: 'applied' });
    expect(at(await served(player), TREE)).toEqual([]);
    await tripToCamp(player);
    expect(at(await served(player), TREE)).toEqual([]);
  });

  it('REQ-RT-010 a hollow tree leaves a free cell', async () => {
    const { player, top } = await heroAtPile(HOLLOW_TREE, 1);
    expect(harvestsIn(await cut(player, top))).toMatchObject([{ payload: { action: 'CUT' } }]);
    expect(at(await served(player), CELL)).toEqual([]);
  });

  it('REQ-RT-009 a cave above two boulders is entered and left, and the stack stays', async () => {
    let ids: string[] = [];
    const player = await heroBeside(BESIDE, (board) => {
      ids = lay(board, CAVE_BOULDER, 3, CELL);
      writeOutcome(board, ids[2], shows('cave-entrance'));
      const token = tokenOnBoard(board.map, ids[2])!;
      const twoSided = { ...token.twoSided!, back: SCHEME };
      croupierOf(board.map).changeTokenState(board.map, token.id, { ...token, twoSided });
    });
    const mined = await mine(player, ids[2]);
    expect(mined).toMatchObject({ result: 'applied', hero: { mapId: player.boardId } });
    expect(mined).not.toHaveProperty('travel');
    await emptyHands(player);

    const entered = await act(player, { targetId: ids[2], action: 'ENTER' });
    expect(entered).toMatchObject({ result: 'applied', travel: { locationKey: 'cave' } });
    const cave = await readStoredWorld(kit().db, player.expeditionId, entered.hero!.mapId);
    const exit = tokensOnBoard(cave.map).find(({ hexobjectKey }) => hexobjectKey === 'cave-exit')!;
    expect(tokenCellOf(cave.map, exit.id)).not.toBeNull();
    expect(await act(player, { targetId: exit.id, action: 'ENTER' })).toMatchObject({
      result: 'applied',
      hero: { mapId: player.boardId },
    });

    const stack = at(await served(player), CELL);
    expect(stack.map(({ id, face }) => [id, face])).toEqual([
      [ids[0], 'FRONT'],
      [ids[1], 'FRONT'],
      [ids[2], 'BACK'],
    ]);
    expect(stack[2]).toMatchObject({ activeKind: 'cave-entrance' });
  });
});
