import { randomUUID } from 'node:crypto';
import { describe, expect, inject, it, vi } from 'vitest';
import type { DelveRecord } from '@hexoflat/engine/delves/delve-record';
import { hexDistance, parseCoordinateKey } from '@hexoflat/engine/utils/hex-utils';
import { exploreCells } from '@hexoflat/engine/world/exploration-test-setup';
import {
  tokenAtHex,
  tokenCellOf,
  tokenOnBoard,
  tokensOnBoard,
} from '@hexoflat/engine/world/token-commands';
import { loadAggregatesForUpdate } from '../player/aggregate-store';
import { BESIDE, CELL, harvestPlay, type Act, type Player } from './harvest-play-kit';
import { readStoredWorld, storeHeroOn } from './world-test-support';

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
