import { randomUUID } from 'node:crypto';
import { describe, expect, inject, it, vi } from 'vitest';
import type { InventoryState } from '@hexoflat/engine/inventory/inventory-state';
import type { DelveRecord } from '@hexoflat/engine/delves/delve-record';
import { hexDistance, parseCoordinateKey } from '@hexoflat/engine/utils/hex-utils';
import { exploreCells } from '@hexoflat/engine/world/exploration-test-setup';
import {
  tokenAtHex,
  tokenCellOf,
  tokenOnBoard,
  tokensOnBoard,
} from '@hexoflat/engine/world/token-commands';
import type { ServerWorld } from '@hexoflat/engine';
import { TokenRegistry } from '@hexoflat/engine/world/token-registry';
import { loadAggregatesForUpdate } from '../player/aggregate-store';
import { envelope } from '../player/player-test-kit';
import { BESIDE, CELL, harvestPlay, type Act, type Player } from './harvest-play-kit';
import {
  blockAround,
  blockWholeBoard,
  journalOf,
  readStoredWorld,
  servedHeroCell,
  storedGameplay,
  storeHeroOn,
} from './world-test-support';

const SINGLE_USE = {
  activeFace: 'BACK',
  outcome: { type: 'TOKEN', hexobjectKey: 'cave-entrance' },
  back: { construction: { delveProfileId: 'silesia-cave-north' } },
  lifecycle: { consumeOn: 'SUCCESSFUL_RETURN' },
};
const DRAWN_CAVE = '10:3';

describe.skipIf(!inject('dbAvailable'))('REQ-RT-057 the secret cave (real Postgres)', () => {
  const play = harvestPlay();
  const { kit, stateOf, boardOf, act, mine, served, at, heroAt, takeQuest, questOf } = play;

  const recordsOf = (player: Player): Promise<DelveRecord[]> =>
    kit().db.transaction(async (tx) => {
      const { progress } = await loadAggregatesForUpdate(tx, player.heroId, ['progress']);
      return Object.values(progress!.state.delves?.records ?? {});
    });

  async function revealed(count: number) {
    const found = await heroAt('boulder', count, 'cave-entrance');
    await takeQuest(found.player, 'stonebreaker');
    expect(await mine(found.player, found.top)).toMatchObject({ result: 'applied' });
    expect(await questOf(found.player)).toMatchObject({ progress: 1 });
    await play.emptyHands(found.player);
    return found;
  }

  async function enterCave(player: Player, targetId: string) {
    const entered = await act(player, { targetId, action: 'ENTER' });
    expect(entered).toMatchObject({ result: 'applied', travel: { locationKey: 'cave' } });
    const { map } = await readStoredWorld(kit().db, player.expeditionId, entered.hero!.mapId);
    const exit = tokensOnBoard(map).find(({ hexobjectKey }) => hexobjectKey === 'cave-exit')!;
    return { entered, exit: exit.id };
  }
  const idsAtCell = (map: ServerWorld['map']) =>
    TokenRegistry.required(map)
      .stackAt(map, parseCoordinateKey(CELL))
      .map(({ id }) => id);
  const leave = (player: Player, targetId: string, more: Partial<Act> = {}) =>
    act(player, { targetId, action: 'ENTER', ...more });

  it.each([5, 3, 1])(
    'REQ-RT-057 REQ-RT-058 REQ-RT-059 REQ-RT-060 the whole life above a stack of %i',
    async (count) => {
      const { player, ids, top } = await revealed(count);
      const lower = ids.slice(0, -1);
      const { map } = await boardOf(player);
      expect(tokenOnBoard(map, top)?.twoSided).toEqual(SINGLE_USE);
      const kept = lower.map((id) => tokenOnBoard(map, id));

      const { entered, exit } = await enterCave(player, top);

      expect(await recordsOf(player)).toMatchObject([{ originTokenId: top, status: 'OPEN' }]);
      const during = await boardOf(player);
      expect(tokenOnBoard(during.map, top)?.twoSided).toEqual(SINGLE_USE);
      expect(JSON.stringify(entered)).not.toMatch(/lifecycle|consumeOn|originTokenId/);

      const home = await leave(player, exit);

      expect(home).toMatchObject({ result: 'applied', hero: { mapId: player.boardId } });
      expect(home.events.filter(({ type }) => type === 'ENTRANCE_CONSUMED')).toMatchObject([
        { payload: { tokenId: top, hexobjectKey: 'boulder', at: parseCoordinateKey(CELL) } },
      ]);
      const after = await boardOf(player);
      expect(tokenOnBoard(after.map, top)).toBeNull();
      expect(lower.map((id) => tokenOnBoard(after.map, id))).toEqual(kept);
      expect(at(await served(player), CELL).map(({ id }) => id)).toEqual(lower);
      expect(await recordsOf(player)).toEqual([]);
      expect(await questOf(player)).toMatchObject({ progress: 1 });
    },
  );

  it('REQ-RT-059 the next boulder offers MINE after the return', async () => {
    const { player, ids, top } = await revealed(5);
    const { exit } = await enterCave(player, top);
    await leave(player, exit);
    await play.giveTools(player.heroId);
    await storeHeroOn(kit().db, player, await boardOf(player), parseCoordinateKey(BESIDE));

    const next = at(await served(player), CELL).at(-1)!;

    expect(next).toMatchObject({ id: ids[3], face: 'FRONT' });
    expect(next.options.map(({ action }) => action)).toEqual(['MINE']);
    expect(await mine(player, ids[3], { toolId: next.options[0].toolId })).toMatchObject({
      result: 'applied',
    });
  });

  it('REQ-RT-063 one command that is sent twice takes one boulder', async () => {
    const { player, ids, top } = await revealed(5);
    const { exit } = await enterCave(player, top);
    const { revision } = (await stateOf(player)).progress!;
    const command = { commandId: randomUUID(), expectedRevision: revision };

    expect(await leave(player, exit, command)).toMatchObject({ result: 'applied' });
    expect(await leave(player, exit, command)).toMatchObject({ replayed: true });
    expect(await leave(player, exit, { expectedRevision: revision })).toMatchObject({
      result: 'conflict',
    });
    expect((await leave(player, exit)).result).toBe('rejected');

    expect(at(await served(player), CELL).map(({ id }) => id)).toEqual(ids.slice(0, -1));
  });

  it('REQ-RT-063 a return that fails after the board is written changes nothing', async () => {
    const { player, ids, top } = await revealed(3);
    const { exit } = await enterCave(player, top);
    const before = [await stateOf(player), await recordsOf(player), await served(player)];
    const service = play.world() as unknown as { indexWorlds(): Promise<void> };
    const failing = vi.spyOn(service, 'indexWorlds').mockRejectedValueOnce(new Error('disk full'));

    await expect(leave(player, exit)).rejects.toThrow('disk full');
    failing.mockRestore();

    expect(tokenOnBoard((await boardOf(player)).map, top)?.twoSided).toEqual(SINGLE_USE);
    expect([await stateOf(player), await recordsOf(player), await served(player)]).toEqual(before);
    expect(await leave(player, exit)).toMatchObject({ result: 'applied' });
    expect(at(await served(player), CELL).map(({ id }) => id)).toEqual(ids.slice(0, -1));
  });

  it('REQ-RT-063 a refused way in or out keeps the boulder', async () => {
    const { player, top } = await revealed(3);
    const will = await play.willOf(player);
    await play.setWill(player, 0);
    expect(await act(player, { targetId: top, action: 'ENTER' })).toMatchObject({
      result: 'rejected',
      code: 'INSUFFICIENT_WILL',
    });
    expect(tokenOnBoard((await boardOf(player)).map, top)?.twoSided).toEqual(SINGLE_USE);

    await play.setWill(player, will);
    const { entered, exit } = await enterCave(player, top);
    const cave = await readStoredWorld(kit().db, player.expeditionId, entered.hero!.mapId);
    const away = cave.map.cells.find(
      ({ coordinates, cellType }) =>
        cellType === 'ground' &&
        hexDistance(coordinates, tokenCellOf(cave.map, exit)!.coordinates) > 1 &&
        !tokenAtHex(cave.map, coordinates),
    )!;
    await storeHeroOn(kit().db, player, cave, away.coordinates);
    expect(await leave(player, exit)).toMatchObject({ result: 'rejected', code: 'NOT_ADJACENT' });
    expect(tokenOnBoard((await boardOf(player)).map, top)?.twoSided).toEqual(SINGLE_USE);
  });

  async function expectNothingChanged(
    player: Player,
    before: Awaited<ReturnType<typeof storedGameplay>>,
    servedBefore: Awaited<ReturnType<typeof served>>,
  ) {
    expect(await storedGameplay(kit().db, player)).toEqual(before);
    expect(await served(player)).toEqual(servedBefore);
  }

  it('REQ-PM-021 REQ-PM-023 a return to a blocked entrance keeps the visit and the boulder', async () => {
    const { player, ids, top } = await revealed(3);
    const { entered, exit } = await enterCave(player, top);
    await blockAround(kit().db, player.expeditionId, player.boardId, parseCoordinateKey(CELL));
    const before = await storedGameplay(kit().db, player);
    const servedBefore = await served(player);

    const refused = await leave(player, exit);

    expect(refused).toMatchObject({
      result: 'rejected',
      code: 'NO_ARRIVAL',
      events: [],
      hero: { locationKey: 'cave', mapId: entered.hero!.mapId },
    });
    await expectNothingChanged(player, before, servedBefore);
    expect(await recordsOf(player)).toMatchObject([{ originTokenId: top, status: 'OPEN' }]);
    const { map } = await boardOf(player);
    expect(idsAtCell(map)).toEqual(ids);
    expect((await journalOf(kit().db, player)).at(-1)).toMatchObject({
      result: 'rejected',
      reason: 'NO_ARRIVAL',
      newRevision: null,
    });
  });

  it('REQ-PM-021 REQ-PM-023 a second entry to a full cave keeps the visit, the boulder and the Will', async () => {
    const { player, ids, top } = await revealed(3);
    const { entered } = await enterCave(player, top);
    await play.backBeside(player);
    await blockWholeBoard(kit().db, player.expeditionId, entered.hero!.mapId);
    const before = await storedGameplay(kit().db, player);
    const servedBefore = await served(player);

    const refused = await act(player, { targetId: top, action: 'ENTER' });

    expect(refused).toMatchObject({
      result: 'rejected',
      code: 'NO_ARRIVAL',
      events: [],
      hero: { mapId: player.boardId, coordinates: parseCoordinateKey(BESIDE) },
    });
    await expectNothingChanged(player, before, servedBefore);
    const [record] = await recordsOf(player);
    expect(record).toMatchObject({ originTokenId: top, status: 'OPEN', currentLevel: 0 });
    expect(record.levels[0]).toMatchObject({ mapId: entered.hero!.mapId });
    expect(idsAtCell((await boardOf(player)).map)).toEqual(ids);
    expect((await journalOf(kit().db, player)).at(-1)).toMatchObject({
      result: 'rejected',
      reason: 'NO_ARRIVAL',
      newRevision: null,
    });
  });

  describe('REQ-PM-019 the exit of a secret cave with a tool in each hand', () => {
    async function insideWithFullHands() {
      const found = await revealed(3);
      const { entered, exit } = await enterCave(found.player, found.top);
      const tools = await play.giveTools(found.player.heroId);
      const cave = await readStoredWorld(kit().db, found.player.expeditionId, entered.hero!.mapId);
      const exitAt = tokenCellOf(cave.map, exit)!.coordinates;
      expect(hexDistance(entered.hero!.coordinates!, exitAt)).toBe(1);
      return { ...found, caveId: cave.map.id, exit, exitAt, tools };
    }

    async function putWeaponInBag(player: Player) {
      const { revision, state } = (await stateOf(player)).inventory!;
      const index = (state as InventoryState).bag.findIndex((item) => item === null);
      return kit().service.execute(
        player.userId,
        envelope(
          player.heroId,
          'MOVE_ITEM',
          {
            from: { container: 'equip', slot: 'weapon' },
            to: { container: 'bag', index },
            split: false,
          },
          revision,
        ),
      );
    }

    it('REQ-PM-019 no hand and no tool opens the exit and nothing changes', async () => {
      const { player, ids, top, caveId, exit, tools } = await insideWithFullHands();
      const { heroId } = player;
      const before = await storedGameplay(kit().db, player);
      const servedBefore = await served(player);
      const journalBefore = await journalOf(kit().db, player);
      const toolIds = [`${heroId}:hand:weapon`, `${heroId}:hand:shield`, tools.axe, tools.pickaxe];

      expect(servedBefore.find(({ id }) => id === exit)!.options).toEqual([]);
      for (const toolId of toolIds)
        expect(await leave(player, exit, { toolId })).toMatchObject({
          result: 'rejected',
          code: 'INVALID_ACTION',
          events: [],
          hero: { locationKey: 'cave', mapId: caveId },
        });

      await expectNothingChanged(player, before, servedBefore);
      expect(await recordsOf(player)).toMatchObject([{ originTokenId: top, status: 'OPEN' }]);
      expect(idsAtCell((await boardOf(player)).map)).toEqual(ids);
      const journal = (await journalOf(kit().db, player)).slice(journalBefore.length);
      expect(journal).toHaveLength(toolIds.length);
      expect(new Set(journal.map(({ result }) => result))).toEqual(new Set(['rejected']));
    });

    it('REQ-PM-028 the removed gate variant of WORLD_TRAVEL does not open the exit', async () => {
      const { player, caveId, exitAt } = await insideWithFullHands();
      const before = await storedGameplay(kit().db, player);
      const servedBefore = await served(player);
      const journalBefore = await journalOf(kit().db, player);
      const { revision } = (await stateOf(player)).progress!;

      const sent = play.world().execute(player.userId, {
        commandId: randomUUID(),
        heroId: player.heroId,
        aggregate: 'progress',
        expectedRevision: revision,
        command: {
          type: 'WORLD_TRAVEL',
          payload: {
            heroId: player.heroId,
            expectedMapId: caveId,
            via: { kind: 'gate', coordinates: exitAt },
          },
        },
      });

      await expect(sent).rejects.toMatchObject({ code: 'INVALID_COMMAND' });
      await expectNothingChanged(player, before, servedBefore);
      expect(await journalOf(kit().db, player)).toEqual(journalBefore);
    });

    it('REQ-PM-024 a freed hand opens the exit and takes one boulder', async () => {
      const { player, ids, top, exit } = await insideWithFullHands();
      expect(await leave(player, exit)).toMatchObject({ code: 'INVALID_ACTION' });
      expect(await putWeaponInBag(player)).toMatchObject({ result: 'applied' });
      const will = await play.willOf(player);

      const home = await leave(player, exit);

      expect(home).toMatchObject({
        result: 'applied',
        hero: { locationKey: 'silesia', mapId: player.boardId },
      });
      expect(home.events.filter(({ type }) => type === 'ENTRANCE_CONSUMED')).toMatchObject([
        { payload: { tokenId: top } },
      ]);
      expect(idsAtCell((await boardOf(player)).map)).toEqual(ids.slice(0, -1));
      expect(await recordsOf(player)).toEqual([]);
      expect(await play.willOf(player)).toBe(will);
      const reloaded = await served(player);
      expect(at(reloaded, CELL).map(({ id }) => id)).toEqual(ids.slice(0, -1));
      expect(servedHeroCell({ tokens: reloaded })).toEqual(home.hero!.coordinates);
    });
  });

  it('REQ-RT-064 a cave that nobody entered survives trips', async () => {
    const { player, ids, top } = await revealed(3);

    await play.backBeside(player);
    await play.backBeside(player);

    expect(at(await served(player), CELL).map(({ id }) => id)).toEqual(ids);
    await enterCave(player, top);
  });

  it('REQ-RT-061 the drawn cave stays after a return', async () => {
    const player = await play.heroBeside('11:3', ({ map }) =>
      exploreCells(map, parseCoordinateKey(DRAWN_CAVE)),
    );
    const id = `${player.boardId}:${DRAWN_CAVE}`;
    await play.emptyHands(player);
    const before = tokenOnBoard((await boardOf(player)).map, id);
    const { exit } = await enterCave(player, id);
    const [record] = await recordsOf(player);
    expect(record).not.toHaveProperty('originTokenId');

    const home = await leave(player, exit);

    expect(home).toMatchObject({ result: 'applied' });
    expect(home.events.map(({ type }) => type)).not.toContain('ENTRANCE_CONSUMED');
    expect(tokenOnBoard((await boardOf(player)).map, id)).toEqual(before);
  });
});
