import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import type { ProgressState } from '@hexoflat/engine/aggregates/progress-state';
import { coordinateKey } from '@hexoflat/engine/utils/hex-utils';
import { exploredKeysOf } from '@hexoflat/engine/world/exploration-test-setup';
import { fogInventory } from '@hexoflat/engine/world/hero-sight-test-setup';
import {
  ensureExpedition,
  readServerDocument,
  writeServerDocument,
} from '../expedition/expedition-store';
import { createTestKit, envelope, type TestKit } from '../player/player-test-kit';
import { readExploredKeys } from './exploration-documents';
import { deleteWorldDocuments } from './world-documents';
import { onHeldMap, placeHeroIn, readStoredWorld, storeHeroOn } from './world-test-support';
import { WorldService } from './world.service';

const dbAvailable = inject('dbAvailable');

describe.skipIf(!dbAvailable)('exploration of a game (real Postgres)', () => {
  let kit: TestKit;
  let world: WorldService;

  beforeAll(() => {
    kit = createTestKit();
    world = new WorldService(kit.db, kit.heroes);
  });
  afterAll(async () => {
    await kit.close();
  });

  async function heroIn(locationKey: string) {
    const { userId, heroId } = await kit.newPlayer();
    const expeditionId = await ensureExpedition(kit.db, userId, heroId);
    const player = { userId, heroId, expeditionId };
    return { ...player, mapId: await relocate(player, locationKey) };
  }

  async function relocate(
    { userId, heroId }: { userId: string; heroId: string },
    locationKey: string,
  ): Promise<string> {
    await placeHeroIn(world, userId, heroId, locationKey);
    const { state } = (await kit.service.snapshot(userId, heroId)).aggregates.progress!;
    return (state as ProgressState).presence!.mapId;
  }

  const exploredOn = (expeditionId: string, mapId: string) =>
    kit.db.transaction((tx) => readExploredKeys(tx, expeditionId, mapId));

  async function walkTo(
    { userId, heroId }: { userId: string; heroId: string },
    target: { columnIndex: number; rowIndex: number },
  ) {
    const progress = (await kit.service.snapshot(userId, heroId)).aggregates.progress!;
    return world.execute(userId, {
      commandId: randomUUID(),
      heroId,
      aggregate: 'progress',
      expectedRevision: progress.revision,
      command: {
        type: 'WORLD_MOVE_TO',
        payload: { heroId, ...onHeldMap('WORLD_MOVE_TO', { target }, progress.state) },
      },
    });
  }

  it('REQ-EXPLORE-04 exploration is saved apart from the board, by game and board without a player', async () => {
    const { heroId, expeditionId, mapId } = await heroIn('silesia');

    const exploration = await readServerDocument(kit.db, expeditionId, 'srv-exploration');
    const board = await readServerDocument(kit.db, expeditionId, `srv-world:${mapId}`);

    const held = await readStoredWorld(kit.db, expeditionId, mapId);
    expect(JSON.parse(exploration!)).toEqual({
      format: 'exploration-v1',
      boards: { [mapId]: [...exploredKeysOf(held.map)] },
    });
    expect(exploration).not.toContain(heroId);
    expect(board).not.toMatch(/explored|revealed/i);
  });

  it('REQ-EXPLORE-05 a static board stays explored after the hero leaves and returns', async () => {
    const player = await heroIn('silesia');
    const before = await exploredOn(player.expeditionId, player.mapId);
    await relocate(player, 'camping');

    const returnedTo = await relocate(player, 'silesia');

    expect(returnedTo).toBe(player.mapId);
    expect(before.length).toBeGreaterThan(0);
    expect(await exploredOn(player.expeditionId, player.mapId)).toEqual(before);
  });

  it('REQ-EXPLORE-06 a deleted board takes its exploration with it', async () => {
    const { expeditionId, mapId } = await heroIn('cave');

    await kit.db.transaction((tx) => deleteWorldDocuments(tx, expeditionId, [mapId]));

    expect(await exploredOn(expeditionId, mapId)).toEqual([]);
  });

  it('REQ-EXPLORE-07 an unknown exploration format is refused as an unsupported save', async () => {
    const { userId, heroId, expeditionId } = await heroIn('silesia');
    const unknown = JSON.stringify({ format: 'exploration-v0', boards: {} });
    await kit.db.transaction((tx) =>
      writeServerDocument(tx, expeditionId, 'srv-exploration', unknown),
    );

    const loading = world.snapshot(userId, heroId);

    await expect(loading).rejects.toMatchObject({ code: 'SAVE_FORMAT_UNSUPPORTED' });
  });

  it('REQ-EXPLORE-08 a refused step explores nothing', async () => {
    const player = await heroIn('silesia');
    const before = await exploredOn(player.expeditionId, player.mapId);

    const refused = await walkTo(player, { columnIndex: 200, rowIndex: 200 });

    expect(refused.result).toBe('rejected');
    expect(await exploredOn(player.expeditionId, player.mapId)).toEqual(before);
  });

  it.each([
    [1, ['8:6 9:6 10:6', '9:7 10:7', '10:8 11:8', '9:9 10:9', '8:10 9:10 10:10']],
    [
      2,
      [
        '7:5 8:5 9:5 10:5',
        '7:6 8:6 9:6 10:6 11:6',
        '6:7 9:7 10:7 11:7',
        '6:8 10:8 11:8 12:8',
        '6:9 9:9 10:9 11:9',
        '7:10 8:10 9:10 10:10 11:10',
        '7:11 8:11 9:11 10:11',
      ],
    ],
  ])('REQ-EXPLORE-09 a step with sight +%i opens its cells and saves them', async (bonus, rows) => {
    const opened = rows.join(' ').split(' ');
    const player = await heroIn('silesia');
    const { userId, heroId, expeditionId, mapId } = player;
    const held = await readStoredWorld(kit.db, expeditionId, mapId);
    await storeHeroOn(kit.db, player, held, { columnIndex: 8, rowIndex: 8 });
    const { revision } = (await kit.service.snapshot(userId, heroId)).aggregates.inventory!;
    const inventory = { ...fogInventory(bonus), heroId };
    const equip = envelope(heroId, 'DEV_SET_INVENTORY', { inventory }, revision);
    await kit.service.execute(userId, equip);
    const before = await exploredOn(expeditionId, mapId);

    const walked = await walkTo(player, { columnIndex: 9, rowIndex: 8 });

    const revealed = walked.revealed.map(({ coordinates }) => coordinateKey(coordinates));
    expect(new Set(revealed)).toEqual(new Set(opened));
    expect(new Set(await exploredOn(expeditionId, mapId))).toEqual(new Set([...before, ...opened]));
  });
});
