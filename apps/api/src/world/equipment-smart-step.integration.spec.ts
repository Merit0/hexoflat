import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import type { ProgressState } from '@hexoflat/engine/aggregates/progress-state';
import type { InventoryState } from '@hexoflat/engine/inventory/inventory-state';
import { testItemToken } from '@hexoflat/engine/tokens/item-token-test-setup';
import { EHexobjectGroup } from '@hexoflat/engine/abstraction/hexobject-abstraction';
import { clientWorldSnapshotSchema } from '@hexoflat/engine/world/server-world';
import { getHexNeighbors } from '@hexoflat/engine/utils/hex-utils';
import { readStoredWorld, onHeldMap, placeHeroIn } from './world-test-support';
import { ensureExpedition, findActiveExpedition } from '../expedition/expedition-store';
import { createTestKit, envelope, type TestKit } from '../player/player-test-kit';
import { WorldService } from './world.service';
import { tokenIdOn } from '@hexoflat/engine/world/token-commands';
import { heroCellOf } from '@hexoflat/engine/world/hero-presence';
import { isExplored } from '@hexoflat/engine/world/exploration-test-setup';

describe.skipIf(!inject('dbAvailable'))('EA-11 Smart Step persistence (real Postgres)', () => {
  let kit: TestKit;
  let world: WorldService;
  beforeAll(() => {
    kit = createTestKit();
    world = new WorldService(kit.db, kit.heroes);
  });
  afterAll(async () => kit.close());

  async function progress(userId: string, heroId: string) {
    const projection = (await kit.service.snapshot(userId, heroId)).aggregates.progress!;
    return { ...projection, state: projection.state as ProgressState };
  }

  async function send(
    userId: string,
    heroId: string,
    type: string,
    payload: Record<string, unknown>,
    commandId: string = randomUUID(),
  ) {
    const current = await progress(userId, heroId);
    return world.execute(userId, {
      commandId,
      heroId,
      aggregate: 'progress',
      expectedRevision: current.revision,
      command: { type, payload: { heroId, ...onHeldMap(type, payload, current.state) } },
    });
  }

  async function equip(userId: string, heroId: string, every: number, equipped = true) {
    const current = (await kit.service.snapshot(userId, heroId)).aggregates.inventory!;
    const inventory = structuredClone(current.state) as InventoryState;
    inventory.equip.shield = null;
    inventory.bag[0] = null;
    const item = {
      id: `${heroId}:smart-step`,
      key: 'shield' as const,
      type: EHexobjectGroup.EQUIPMENT,
      amount: 1,
      token: {
        ...testItemToken(heroId, 'smart-step', 'shield')!,
        attributes: [{ key: 'smart-step', value: every }],
      },
    };
    if (equipped) inventory.equip.shield = item;
    else inventory.bag[0] = item;
    const result = await kit.service.execute(
      userId,
      envelope(heroId, 'DEV_SET_INVENTORY', { inventory }, current.revision),
    );
    expect(result.result).toBe('applied');
    return result;
  }

  async function walk(userId: string, heroId: string, commandId?: string) {
    const current = await progress(userId, heroId);
    const expedition = await ensureExpedition(kit.db, userId, heroId);
    const held = await readStoredWorld(kit.db, expedition, current.state.presence!.mapId);
    const target = getHexNeighbors(heroCellOf(held)!).find((at) =>
      held.map.cells.some(
        (tile) =>
          tile.coordinates.columnIndex === at.columnIndex &&
          tile.coordinates.rowIndex === at.rowIndex &&
          isExplored(held.map, tile.coordinates) &&
          tokenIdOn(held.map, tile) === null &&
          tile.cellType === 'ground',
      ),
    );
    expect(target).toBeDefined();
    const result = await send(userId, heroId, 'WORLD_MOVE_TO', { target }, commandId);
    return { result, target };
  }

  it('waives four of twenty paid-zone steps, preserves reloads and never reapplies a replay', async () => {
    const { userId, heroId } = await kit.newPlayer();
    await equip(userId, heroId, 5);
    await placeHeroIn(world, userId, heroId, 'silesia');
    expect((await send(userId, heroId, 'WORLD_ENTER', { locationKey: 'silesia' })).result).toBe(
      'applied',
    );
    for (let index = 0; index < 20; index++) {
      expect((await walk(userId, heroId)).result.result).toBe('applied');
      // A fresh service reads the saved aggregate/map, rather than retaining a local counter.
      world = new WorldService(kit.db, kit.heroes);
      expect((await progress(userId, heroId)).state.paidSteps).toBe(index + 1);
    }
    expect((await progress(userId, heroId)).state).toMatchObject({
      steps: 20,
      paidSteps: 20,
      knowledge: { current: 34 },
    });
    const commandId = randomUUID();
    const before = await progress(userId, heroId);
    const { result, target } = await walk(userId, heroId, commandId);
    expect(result.result).toBe('applied');
    const replay = await world.execute(userId, {
      commandId,
      heroId,
      aggregate: 'progress',
      expectedRevision: before.revision,
      command: {
        type: 'WORLD_MOVE_TO',
        payload: { heroId, ...onHeldMap('WORLD_MOVE_TO', { target }, before.state) },
      },
    });
    expect(replay.replayed).toBe(true);
    expect((await progress(userId, heroId)).state).toMatchObject({
      paidSteps: 21,
      knowledge: { current: 33 },
    });
  });

  it('loads owned equipment for the legacy KNOWLEDGE step path too', async () => {
    const { userId, heroId } = await kit.newPlayer();
    await equip(userId, heroId, 1);
    await placeHeroIn(world, userId, heroId, 'silesia');
    const current = await progress(userId, heroId);
    const snapshot = clientWorldSnapshotSchema.parse(await world.ensure(userId, heroId, 'silesia'));
    const target = snapshot.reach.find(({ steps }) => steps === 1)!.at;
    const result = await kit.service.execute(
      userId,
      envelope(
        heroId,
        'KNOWLEDGE',
        {
          revision: current.state.knowledge.revision,
          action: { kind: 'step', target },
        },
        current.revision,
        { aggregate: 'progress' },
      ),
    );
    expect(result.result).toBe('applied');
    expect((await progress(userId, heroId)).state).toMatchObject({
      paidSteps: 1,
      knowledge: { current: 50 },
    });
  });

  it('REQ-MOVE-42 equipment commands before world entry leave the expedition absent', async () => {
    const { userId, heroId } = await kit.newPlayer();
    const seeded = await equip(userId, heroId, 2, false);
    const bag = { container: 'bag', index: 0 };
    const shield = { container: 'equip', slot: 'shield' };
    const equipped = await kit.service.execute(
      userId,
      envelope(
        heroId,
        'MOVE_ITEM',
        { from: bag, to: shield },
        seeded.aggregates.inventory!.revision,
      ),
    );
    const removed = await kit.service.execute(
      userId,
      envelope(
        heroId,
        'AUTO_PLACE_ITEM',
        { from: shield, toContainer: 'bag' },
        equipped.aggregates.inventory!.revision,
      ),
    );

    expect(removed.result).toBe('applied');
    expect(seeded).not.toHaveProperty('reach');
    expect(equipped).not.toHaveProperty('reach');
    expect(removed).not.toHaveProperty('reach');
    expect(await findActiveExpedition(kit.db, heroId)).toBeNull();
  });

  it('REQ-MOVE-31 returns fresh costs when MOVE_ITEM equips and removes Smart Step', async () => {
    const { userId, heroId } = await kit.newPlayer();
    await placeHeroIn(world, userId, heroId, 'silesia');
    await equip(userId, heroId, 1, false);
    const bag = { container: 'bag', index: 0 };
    const shield = { container: 'equip', slot: 'shield' };
    const current = (await kit.service.snapshot(userId, heroId)).aggregates.inventory!;
    const equipped = await kit.service.execute(
      userId,
      envelope(heroId, 'MOVE_ITEM', { from: bag, to: shield }, current.revision),
    );
    const removed = await kit.service.execute(
      userId,
      envelope(
        heroId,
        'MOVE_ITEM',
        { from: shield, to: bag },
        equipped.aggregates.inventory!.revision,
      ),
    );

    expect(equipped.reach?.length).toBeGreaterThan(0);
    expect(equipped.reach?.map(({ cost }) => cost)).toEqual(equipped.reach?.map(() => 0));
    expect(removed.reach?.map(({ cost }) => cost)).toEqual(
      equipped.reach?.map(({ steps }) => steps),
    );
  });

  it('REQ-MOVE-32 predicts the free step after KNOWLEDGE advances Smart Step', async () => {
    const { userId, heroId } = await kit.newPlayer();
    await placeHeroIn(world, userId, heroId, 'silesia');
    await equip(userId, heroId, 2);
    const snapshot = clientWorldSnapshotSchema.parse(await world.ensure(userId, heroId, 'silesia'));
    const target = snapshot.reach.find(({ steps }) => steps === 1)!;
    const current = await progress(userId, heroId);
    const moved = await kit.service.execute(
      userId,
      envelope(
        heroId,
        'KNOWLEDGE',
        {
          revision: current.state.knowledge.revision,
          action: { kind: 'step', target: target.at },
        },
        current.revision,
        { aggregate: 'progress' },
      ),
    );

    expect(target.cost).toBe(1);
    expect(
      moved.reach?.find(
        ({ at }) =>
          at.columnIndex === target.via.columnIndex && at.rowIndex === target.via.rowIndex,
      ),
    ).toMatchObject({ cost: 0, steps: 1 });
    const { result: walked } = await walk(userId, heroId);
    expect(walked.events).not.toContainEqual(expect.objectContaining({ type: 'WILL_SPENT' }));
  });

  it('keeps the phase through camp, bag/equip swaps and rejected zero-Will steps', async () => {
    const { userId, heroId } = await kit.newPlayer();
    await equip(userId, heroId, 5, false);
    await placeHeroIn(world, userId, heroId, 'silesia');
    for (let index = 0; index < 4; index++)
      expect((await walk(userId, heroId)).result.result).toBe('applied');
    expect((await progress(userId, heroId)).state.knowledge.current).toBe(46);
    await placeHeroIn(world, userId, heroId, 'camping');
    expect((await walk(userId, heroId)).result.result).toBe('applied');
    expect((await progress(userId, heroId)).state.paidSteps).toBe(4);
    await equip(userId, heroId, 5);
    await placeHeroIn(world, userId, heroId, 'silesia');
    const current = await progress(userId, heroId);
    const spent = await kit.service.execute(
      userId,
      envelope(
        heroId,
        'DEV_SET_KNOWLEDGE',
        {
          revision: current.state.knowledge.revision,
          knowledge: { ...current.state.knowledge, current: 0 },
        },
        current.revision,
        { aggregate: 'progress' },
      ),
    );
    expect(spent.result).toBe('applied');
    expect((await walk(userId, heroId)).result.result).toBe('applied');
    expect((await progress(userId, heroId)).state).toMatchObject({
      paidSteps: 5,
      knowledge: { current: 0 },
    });
    const before = await progress(userId, heroId);
    expect((await walk(userId, heroId)).result).toMatchObject({
      result: 'rejected',
      code: 'INSUFFICIENT_WILL',
    });
    expect(await progress(userId, heroId)).toEqual(before);
    await equip(userId, heroId, 3);
    expect((await walk(userId, heroId)).result.result).toBe('applied');
    expect((await progress(userId, heroId)).state.paidSteps).toBe(6);
  });
});
