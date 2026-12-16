import { expect, it } from 'vitest';
import { delveProfileOf } from '../content/delves';
import { closeDelve, openDelve } from '../delves/delve-record';
import { grantDelveKey } from '../delves/delve-keys';
import { HERO, SEED, WEST, inside } from './delve-world-test-setup';
import { resetDelvesWorld } from './reset-delves-world';

it.skip('REQ-DELVE-003 deletes open levels and cooldowns while keeping the hero’s progress', () => {
  const { run, gate } = inside();
  const west = openDelve(run.progress.delves!, {
    heroId: HERO,
    entranceId: 'silesia-north.6-3',
    secret: SEED,
    profile: delveProfileOf(WEST),
  });
  run.progress.delves = closeDelve(west.delves, west.record, {
    heroId: HERO,
    dayId: 1,
    reason: 'DEATH',
  }).delves;
  const inventory = { current: run.inventory, events: [] };
  expect(grantDelveKey(inventory, run.world.mapId)).toBe(true);
  run.inventory = inventory.current;

  const reset = resetDelvesWorld(run);
  if (!reset.ok) throw new Error(reset.code);

  expect(reset.destination.locationKey).toBe('camping');
  expect(reset.removed).toEqual([run.world.mapId]);
  expect(reset.progress).toMatchObject({
    delves: { opened: run.progress.delves.opened, records: {} },
    presence: { locationKey: 'camping', mapId: reset.destination.mapId },
    knowledge: run.progress.knowledge,
  });
  expect(reset.progress.delves?.records).toEqual({});
  expect(reset.inventory.bag.map((cell) => cell?.delveMapId)).not.toContain(run.world.mapId);
  expect(run.progress.delves.records[gate.id].status).toBe('OPEN');

  const fromSurface = resetDelvesWorld({
    ...run,
    world: reset.destination,
    progress: reset.progress,
  });
  expect(fromSurface).toMatchObject({ ok: true, removed: [], destination: reset.destination });
});
