import { randomUUID } from 'node:crypto';
import { describe, expect, inject, it } from 'vitest';
import { parseCoordinateKey } from '@hexoflat/engine/utils/hex-utils';
import { hideCells } from '@hexoflat/engine/world/exploration-test-setup';
import { croupierOf } from '@hexoflat/engine/world/game-boards';
import { tokenOnBoard } from '@hexoflat/engine/world/token-commands';
import { BESIDE, CELL, harvestPlay, TREE } from './harvest-play-kit';
import { storeHeroOn } from './world-test-support';

describe.skipIf(!inject('dbAvailable'))('REQ-RT-035 shipped resources (real Postgres)', () => {
  const {
    kit,
    stateOf,
    willOf,
    boardOf,
    emptyHands,
    lay,
    heroBeside,
    act,
    mine,
    cut,
    served,
    at,
    harvestsIn,
    amountOf,
    tripToCamp,
    heroAt,
    backBeside,
    takeQuest,
    questOf,
  } = harvestPlay();

  it.each([
    ['tree', 1, 'wooden-log', 1],
    ['boulder', 5, 'stone', 2],
    ['boulder', 3, 'diamond', 2],
  ] as const)(
    'REQ-RT-032 REQ-RT-035 a %s of a stack of %i gives one %s after a trip',
    async (kind, count, item, price) => {
      const { player, ids, top } = await heroAt(kind, count, item);
      const will = await willOf(player);
      const harvest = kind === 'tree' ? cut : mine;

      const harvested = await harvest(player, top);

      expect(harvestsIn(harvested)).toHaveLength(1);
      expect(await willOf(player)).toBe(will - price);
      expect(await amountOf(player, item)).toBe(0);
      const shown = at(await served(player), CELL);
      expect(shown.map(({ id }) => id)).toEqual(ids);
      expect(shown.at(-1)).toMatchObject({ kind, face: 'BACK', activeKind: item });
      expect(JSON.stringify(shown)).not.toMatch(/amount|quantity/);

      await backBeside(player);
      expect(at(await served(player), CELL).at(-1)).toMatchObject({ activeKind: item });
      await emptyHands(player);
      const taken = await act(player, { targetId: top, action: 'TAKE' });

      expect(taken).toMatchObject({ result: 'applied' });
      expect(await amountOf(player, item)).toBe(1);
      await backBeside(player);
      expect(at(await served(player), CELL).map(({ id, face }) => [id, face])).toEqual(
        ids.slice(0, -1).map((id) => [id, 'FRONT']),
      );
    },
  );

  it('REQ-RT-026 a saved cave with an unknown profile refuses ENTER and writes nothing', async () => {
    const { player, top } = await heroAt('boulder', 2, 'cave-entrance');
    await mine(player, top);
    const board = await boardOf(player);
    const token = tokenOnBoard(board.map, top)!;
    const back = { construction: { delveProfileId: 'no-such-cave' } };
    const twoSided = { ...token.twoSided!, back };
    croupierOf(board.map).changeTokenState(board.map, top, { ...token, twoSided });
    await storeHeroOn(kit().db, player, board, parseCoordinateKey(BESIDE));
    await emptyHands(player);
    const before = [await stateOf(player), await served(player)];

    expect(await act(player, { targetId: top, action: 'ENTER' })).toMatchObject({
      result: 'rejected',
      code: 'UNKNOWN_DELVE_PROFILE',
    });

    expect([await stateOf(player), await served(player)]).toEqual(before);
  });

  it.each([
    ['CUT', 'tree', 'wooden-log', cut],
    ['MINE', 'boulder', 'stone', mine],
  ] as const)('REQ-RT-033 %s on a fogged %s writes nothing', async (_a, kind, item, harvest) => {
    const { player, top } = await heroAt(kind, 1, item);
    const board = await boardOf(player);
    hideCells(board.map, parseCoordinateKey(CELL));
    await storeHeroOn(kit().db, player, board);
    const hidden = await boardOf(player);
    expect(at(await served(player), CELL)).toEqual([]);
    const before = await stateOf(player);

    const refused = await harvest(player, top);

    expect(refused).toMatchObject({ result: 'rejected', code: 'HIDDEN' });
    expect(harvestsIn(refused as { events: { type: string }[] })).toEqual([]);
    expect(await stateOf(player)).toEqual(before);
    expect(tokenOnBoard((await boardOf(player)).map, top)).toEqual(tokenOnBoard(hidden.map, top));
  });

  it('REQ-RT-027 REQ-RT-035 the drawn tree is cut, taken and stays away', async () => {
    const player = await heroBeside('4:5', () => undefined);
    const id = `${player.boardId}:${TREE}`;
    expect(await cut(player, id)).toMatchObject({ result: 'applied' });
    await emptyHands(player);
    expect(await act(player, { targetId: id, action: 'TAKE' })).toMatchObject({
      result: 'applied',
    });
    expect(await amountOf(player, 'wooden-log')).toBe(1);
    await tripToCamp(player);
    expect(at(await served(player), TREE)).toEqual([]);
  });

  it('REQ-RT-051 REQ-RT-052 a quest counts one harvest once: no replay, refusal or TAKE', async () => {
    const { player, top } = await heroAt('boulder', 2, 'stone');
    await takeQuest(player, 'stonebreaker');
    const { revision } = (await stateOf(player)).progress!;
    const command = { commandId: randomUUID(), expectedRevision: revision };

    expect(await mine(player, top, command)).toMatchObject({ result: 'applied' });
    expect(await mine(player, top, command)).toMatchObject({ replayed: true });
    expect(await mine(player, top)).toMatchObject({ result: 'rejected' });
    expect(await questOf(player)).toMatchObject({ questId: 'stonebreaker', progress: 1 });

    await emptyHands(player);
    expect(await act(player, { targetId: top, action: 'TAKE' })).toMatchObject({
      result: 'applied',
    });
    expect(await questOf(player)).toMatchObject({ progress: 1, state: 'active' });
  });

  it('REQ-RT-051 REQ-RT-052 five boulders give exactly five steps, one tree gives one', async () => {
    const { player: miner } = await heroAt('boulder', 1, 'stone');
    await takeQuest(miner, 'stonebreaker');
    for (let step = 1; step <= 5; step += 1) {
      const board = await boardOf(miner);
      for (const { id } of at(await served(miner), CELL))
        if (step > 1) croupierOf(board.map).removeToken(board.map, id);
      const [id] =
        step > 1 ? lay(board, 'boulder', 1, CELL) : at(await served(miner), CELL).map((t) => t.id);
      await storeHeroOn(kit().db, miner, board, parseCoordinateKey(BESIDE));
      expect(await mine(miner, id)).toMatchObject({ result: 'applied' });
      expect(await questOf(miner)).toMatchObject({ progress: step });
    }

    const { player: cutter, top } = await heroAt('tree', 1, 'wooden-log');
    await takeQuest(cutter, 'woodcutter');
    expect(await cut(cutter, top)).toMatchObject({ result: 'applied' });
    expect(await questOf(cutter)).toMatchObject({ questId: 'woodcutter', progress: 1 });
  });
});
