import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import type { ProgressState } from '@hexoflat/engine/aggregates/progress-state';
import type { LocationKey } from '@hexoflat/engine/registry/location-key';
import { hexDistance } from '@hexoflat/engine/utils/hex-utils';
import type { ClientWorldSnapshot } from '@hexoflat/engine/world/server-world';
import { ensureExpedition } from '../expedition/expedition-store';
import { createTestKit, type TestKit } from '../player/player-test-kit';
import {
  onHeldMap,
  placeHeroIn,
  readStoredWorld,
  servedHeroCell,
  storeHeroOn,
} from './world-test-support';
import { WorldService } from './world.service';

const AURORA_GATE = { columnIndex: 7, rowIndex: 14 };
const NORTH_GATE = { columnIndex: 10, rowIndex: 4 };

describe.skipIf(!inject('dbAvailable'))('the way to Aurora (real Postgres)', () => {
  let kit: TestKit;
  let world: WorldService;

  beforeAll(() => {
    kit = createTestKit();
    world = new WorldService(kit.db, kit.heroes);
  });
  afterAll(async () => {
    await kit.close();
  });

  async function progressOf(userId: string, heroId: string) {
    const { revision, state } = (await kit.service.snapshot(userId, heroId)).aggregates.progress!;
    return { revision, state: state as ProgressState };
  }

  const served = async (userId: string, heroId: string) =>
    (await world.snapshot(userId, heroId)) as ClientWorldSnapshot;

  async function enterGate(userId: string, heroId: string) {
    const { tokens } = await served(userId, heroId);
    const gate = tokens.find(({ kind }) => kind === 'heaven-portal')!;
    const { revision, state } = await progressOf(userId, heroId);
    const payload = { toolId: `${heroId}:hand:weapon`, targetId: gate.id, action: 'ENTER' };
    return world.execute(userId, {
      commandId: randomUUID(),
      heroId,
      aggregate: 'progress',
      expectedRevision: revision,
      command: {
        type: 'WORLD_INTERACT',
        payload: { heroId, ...onHeldMap('WORLD_INTERACT', payload, state) },
      },
    });
  }

  it('REQ-HEAVEN-001 the server opens Aurora, saves it and brings the hero back for free', async () => {
    const { userId, heroId } = await kit.newPlayer();
    await placeHeroIn(world, userId, heroId, 'silesia-north');
    const expeditionId = await ensureExpedition(kit.db, userId, heroId);
    const north = await served(userId, heroId);
    const held = await readStoredWorld(kit.db, expeditionId, north.boardId);
    await storeHeroOn(kit.db, { heroId, expeditionId }, held, { columnIndex: 10, rowIndex: 5 });
    const will = (await progressOf(userId, heroId)).state.knowledge.current;

    const up = await enterGate(userId, heroId);
    const aurora = await served(userId, heroId);
    const back = await enterGate(userId, heroId);
    const home = await served(userId, heroId);

    expect(up).toMatchObject({ result: 'applied', travel: { locationKey: 'aurora' } });
    expect(aurora.locationKey satisfies LocationKey).toBe('aurora');
    expect(hexDistance(servedHeroCell(aurora)!, AURORA_GATE)).toBe(1);
    expect(back).toMatchObject({ result: 'applied', travel: { locationKey: 'silesia-north' } });
    expect(home.boardId).toBe(north.boardId);
    expect(hexDistance(servedHeroCell(home)!, NORTH_GATE)).toBe(1);
    expect((await progressOf(userId, heroId)).state.knowledge.current).toBe(will);
    expect(JSON.stringify([north, aurora])).not.toContain('transition');
  });

  it('REQ-GATE-055 every gate offers ENTER to a free hand while the teleport is off', async () => {
    const { userId, heroId } = await kit.newPlayer();
    await placeHeroIn(world, userId, heroId, 'silesia-north');
    const expeditionId = await ensureExpedition(kit.db, userId, heroId);
    const north = await served(userId, heroId);
    const held = await readStoredWorld(kit.db, expeditionId, north.boardId);
    await storeHeroOn(kit.db, { heroId, expeditionId }, held, { columnIndex: 10, rowIndex: 5 });
    for (const teleport of [true, false]) {
      const { revision } = await progressOf(userId, heroId);
      const switched = await kit.service.execute(userId, {
        commandId: randomUUID(),
        heroId,
        aggregate: 'progress',
        expectedRevision: revision,
        command: { type: 'SWITCH_TELEPORT', payload: { heroId, teleport } },
      });
      expect(switched).toMatchObject({ result: 'applied' });
    }

    const { tokens } = await served(userId, heroId);
    const up = await enterGate(userId, heroId);
    const back = await enterGate(userId, heroId);

    expect(tokens.find(({ kind }) => kind === 'heaven-portal')?.options).toHaveLength(2);
    expect([up.result, back.result]).toEqual(['applied', 'applied']);
  });
});
