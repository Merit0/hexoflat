import { describe, expect, it, vi } from 'vitest';
import { emptyProgressState } from '../aggregates/progress-state';
import { DELVE_PROFILES } from '../content/delves';
import { delveEntranceId, openDelveAt } from '../delves/delve-record';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { emptyInventoryState } from '../inventory/inventory-state';
import { HEXOBJECT_KEYS, type THexobjectKey } from '../registry/hexobjects-registry';
import type { LocationKey } from '../registry/location-key';
import { coordinateKey, getHexNeighbors, hexDistance } from '../utils/hex-utils';
import { isExhausted, settleExhaustion } from './exhaustion';
import { respawnWorld } from './respawn-world';
import { createServerWorld, worldDropContext, type ServerWorld } from './server-world';
import { travelWorld, type TravelRun } from './travel';
import { stepWorld, tickWorld } from './world-commands';

const HERO = 'hero-1';
const SEED = 'seed';
const [NORTH, WEST] = DELVE_PROFILES.map(({ id }) => id);

function game() {
  const docs = new Map<string, ServerWorld>();
  const index: Partial<Record<LocationKey, string>> = {};
  const save = (world: ServerWorld) => {
    docs.set(world.mapId, world);
    index[world.locationKey] = world.mapId;
  };
  for (const key of ['camping', 'silesia'] as const)
    save(createServerWorld(key, `${key}-1`, SEED, HERO));
  const create = vi.fn((key: LocationKey) => createServerWorld(key, `fresh-${key}`, SEED, HERO));
  const run: TravelRun = {
    world: docs.get('silesia-1')!,
    progress: emptyProgressState(HERO),
    inventory: emptyInventoryState(HERO),
    heroId: HERO,
    now: 1_000,
    loadStored: (key) => docs.get(index[key] ?? '') ?? null,
    loadById: (mapId) => docs.get(mapId) ?? null,
    create,
  };
  return { docs, run, create, save };
}

function freeBeside(world: ServerWorld) {
  return world.map.tiles.find(
    (tile) =>
      getHexNeighbors(world.heroCoordinates!).some(
        (hex) => coordinateKey(hex) === coordinateKey(tile.coordinates),
      ) &&
      !tile.hexobject &&
      tile.terrain === 'ground',
  )!;
}

function place(world: ServerWorld, key: THexobjectKey, profileId?: string) {
  const tile = freeBeside(world);
  tile.hexobject = HexObjectFactory.create(key, tile.coordinates);
  if (profileId)
    (tile.hexobject as { construction?: object }).construction = {
      ...(tile.hexobject as { construction?: object }).construction,
      delveProfileId: profileId,
    };
  tile.isRevealed = true;
  return tile.coordinates;
}

function entrance(world: ServerWorld, profileId: string) {
  const coordinates = place(world, HEXOBJECT_KEYS.CAVE_ENTRANCE, profileId);
  return { coordinates, id: delveEntranceId('silesia', coordinates) };
}

function travel(run: TravelRun, coordinates: { columnIndex: number; rowIndex: number }) {
  const out = travelWorld(run, { kind: 'gate', coordinates });
  if (!out.ok) throw new Error(out.code);
  return out;
}

function inside(profileId = NORTH) {
  const table = game();
  const gate = entrance(table.run.world, profileId);
  const out = travel(table.run, gate.coordinates);
  table.save(out.destination);
  const run: TravelRun = { ...table.run, world: out.destination, progress: out.progress };
  return { ...table, gate, out, run };
}

const types = ({ events }: { events: { type: string }[] }) => events.map(({ type }) => type);

describe('REQ-DELVE-003 the entrances of one location', () => {
  it('REQ-DELVE-003 two entrances open two caves with their own map and tier', () => {
    const { run, create } = game();
    const north = entrance(run.world, NORTH);
    const west = entrance(run.world, WEST);
    const first = travel(run, north.coordinates);
    run.progress = first.progress;
    const second = travel(run, west.coordinates);
    expect(second.destination.mapId).not.toBe(first.destination.mapId);
    expect([first, second].map(({ destination }) => worldDropContext(destination).mapTier)).toEqual(
      DELVE_PROFILES.slice(0, 2).map(({ tier }) => tier),
    );
    expect(Object.keys(second.progress.delves!.records).sort()).toEqual([north.id, west.id].sort());
    expect(create).not.toHaveBeenCalled();
  });
});

describe('REQ-DELVE-004 the gate issues the delve commands', () => {
  it('REQ-DELVE-004 entering an OPEN delve again shows the same map and the saved hero hex', () => {
    const { run, gate, out, save, docs } = inside();
    const step = stepWorld(run, freeBeside(run.world).coordinates);
    if (!step.ok) throw new Error(step.code);
    save(step.world);
    const again = travel(
      { ...run, world: docs.get('silesia-1')!, progress: step.progress },
      gate.coordinates,
    );
    expect(again.destination.mapId).toBe(out.destination.mapId);
    expect(again.destination.heroCoordinates).toEqual(step.world.heroCoordinates);
    expect(types(again)).not.toContain('DELVE_OPENED');
  });

  it('REQ-DELVE-004 leaving through the entrance costs 0 Will and works at zero Will', () => {
    const { run, create, gate } = inside();
    const spot = place(run.world, HEXOBJECT_KEYS.CAVE_EXIT);
    run.progress.knowledge.current = 0;
    const left = travel(run, spot);
    expect(left.progress.knowledge.current).toBe(0);
    expect(left.progress.delves).toEqual({ opened: { [gate.id]: 1 }, records: {} });
    expect(types(left)).toContain('DELVE_FREED');
    expect(types(left)).not.toContain('WILL_SPENT');
    expect(create).not.toHaveBeenCalled();
  });

  it('REQ-DELVE-004 an entrance with too little Will opens nothing', () => {
    const { run } = game();
    const { coordinates } = entrance(run.world, NORTH);
    run.progress.knowledge.current = 1;
    const out = travelWorld(run, { kind: 'gate', coordinates });
    expect(out.ok).toBe(false);
    expect(types(out)).not.toContain('DELVE_OPENED');
    expect(run.progress.delves).toBeUndefined();
  });

  it('REQ-DELVE-004 death closes the delve and respawn builds no cave', () => {
    const { run, gate, create } = inside();
    run.progress.health.current = 0;
    const out = respawnWorld(run);
    if (!out.ok) throw new Error(out.code);
    expect(out.events).toContainEqual(
      expect.objectContaining({
        type: 'DELVE_CLOSED',
        payload: expect.objectContaining({ reason: 'DEATH', closedUntilDay: 2 }) as unknown,
      }),
    );
    expect(out.progress.delves?.records[gate.id]).toMatchObject({ status: 'CLOSED', levels: [] });
    expect(create).not.toHaveBeenCalled();
  });
});

describe('REQ-DELVE-005 a closed entrance', () => {
  it('REQ-DELVE-005 refuses with the day number and charges nothing, then opens again', () => {
    const { run, gate, docs } = inside();
    run.progress.health.current = 0;
    const dead = respawnWorld(run);
    if (!dead.ok) throw new Error(dead.code);
    const outside: TravelRun = {
      ...run,
      world: docs.get('silesia-1')!,
      progress: dead.progress,
    };
    const before = structuredClone(dead.progress);
    const refused = travelWorld(outside, { kind: 'gate', coordinates: gate.coordinates });
    expect(refused).toMatchObject({
      ok: false,
      code: 'DELVE_CLOSED',
      events: [{ type: 'DELVE_REJECTED', payload: { closedUntilDay: 2 } }],
    });
    expect(outside.progress).toEqual(before);

    const day = { id: 2, startedAt: 1, willSpent: 0, questsCompleted: 0, caveTrips: 0 };
    const opened = travel({ ...outside, progress: { ...before, day } }, gate.coordinates);
    expect(types(opened)).toEqual(expect.arrayContaining(['DELVE_FREED', 'DELVE_OPENED']));
    expect(opened.destination.mapId).not.toBe(run.world.mapId);
  });
});

describe('REQ-DELVE-020 exhaustion', () => {
  it('REQ-DELVE-020 the step that spends the last Will sends the hero home and closes the delve', () => {
    const { run, gate } = inside();
    run.progress.knowledge.current = 1;
    run.progress.health.current = 2;
    const stepped = stepWorld(run, freeBeside(run.world).coordinates);
    const out = settleExhaustion(run, stepped);
    if (!out.ok) throw new Error(out.code);
    expect(out.respawn?.destination.locationKey).toBe('camping');
    expect(out.progress.presence?.locationKey).toBe('camping');
    expect(out.progress.health.current).toBe(2);
    expect(out.progress.delves?.records[gate.id].status).toBe('CLOSED');
    expect(types(out)).toEqual(expect.arrayContaining(['DELVE_CLOSED', 'HERO_RESPAWNED']));
    expect(out.events.find(({ type }) => type === 'DELVE_CLOSED')?.payload).toMatchObject({
      reason: 'EXHAUSTED',
    });
  });

  it('REQ-DELVE-020 with Will left nothing happens', () => {
    const { run } = inside();
    run.progress.knowledge.current = 2;
    const out = settleExhaustion(run, stepWorld(run, freeBeside(run.world).coordinates));
    expect(out).toMatchObject({ ok: true, respawn: null });
  });

  it('REQ-DELVE-020 zero Will outside a delve changes nothing', () => {
    const { run } = game();
    run.progress.knowledge.current = 0;
    expect(settleExhaustion(run, tickWorld(run))).toMatchObject({ ok: true, respawn: null });
  });

  it('REQ-DELVE-020 a pending action, an engagement or a battle is resolved first', () => {
    const { run } = inside();
    run.progress.knowledge.current = 0;
    const world = { ...run.world, heroCoordinates: freeBeside(run.world).coordinates };
    expect(isExhausted(world, run.progress)).toBe(true);
    const busy = (patch: object) => ({ ...world, ...patch });
    expect(isExhausted(busy({ engagement: {} }), run.progress)).toBe(false);
    expect(isExhausted(busy({ battle: {} }), run.progress)).toBe(false);
    freeBeside(run.world).pendingAction = { completesAt: 9 } as never;
    expect(isExhausted(world, run.progress)).toBe(false);
  });

  it('REQ-DELVE-020 the hero stands in the camp inside the board and the delve is no longer open', () => {
    const { run } = inside();
    run.progress.knowledge.current = 0;
    run.world = { ...run.world, heroCoordinates: freeBeside(run.world).coordinates };
    const out = settleExhaustion(run, tickWorld(run));
    if (!out.ok || !out.respawn) throw new Error('not exhausted');
    const camp = out.respawn.destination;
    expect(
      camp.map.tiles.some((tile) => hexDistance(tile.coordinates, camp.heroCoordinates!) === 0),
    ).toBe(true);
    expect(openDelveAt(out.progress.delves, run.world.mapId)).toBeUndefined();
  });
});

describe('REQ-DELVE-020 the free exit of the first level', () => {
  it('REQ-DELVE-020 entering with the last Will exhausts nobody: the hero stands at the free exit', () => {
    const { run, save } = game();
    const gate = entrance(run.world, NORTH);
    run.progress.knowledge.current = 2;
    const out = travel(run, gate.coordinates);
    save(out.destination);
    expect(out.destination.locationKey).toBe('cave');
    expect(out.progress.knowledge.current).toBe(0);
    expect(out.progress.delves?.records[gate.id]).toMatchObject({
      status: 'OPEN',
      levels: [{ arrival: out.destination.heroCoordinates }],
    });
    expect(types(out)).not.toContain('DELVE_CLOSED');

    const waiting: TravelRun = { ...run, world: out.destination, progress: out.progress };
    expect(settleExhaustion(waiting, tickWorld(waiting))).toMatchObject({
      ok: true,
      respawn: null,
    });
    const exit = getHexNeighbors(out.destination.heroCoordinates!).find((hex) =>
      out.destination.map.tiles.some(
        (tile) =>
          coordinateKey(tile.coordinates) === coordinateKey(hex) &&
          tile.hexobject?.hexobjectKey === HEXOBJECT_KEYS.CAVE_EXIT,
      ),
    )!;
    const left = travel(waiting, exit);
    expect(left.destination.locationKey).toBe('silesia');
    expect(left.progress.delves?.records).toEqual({});
    expect(types(left)).toContain('DELVE_FREED');
  });

  it('REQ-DELVE-020 coming back to the arrival hex with the last Will is safe, one hex further is not', () => {
    const { run } = inside();
    const arrival = { ...run.world.heroCoordinates! };
    const away = freeBeside(run.world).coordinates;
    const at = (hex: typeof arrival) => ({ ...run.world, heroCoordinates: hex });
    run.progress.knowledge.current = 1;
    const back = settleExhaustion(run, stepWorld({ ...run, world: at(away) }, arrival));
    expect(back).toMatchObject({
      ok: true,
      respawn: null,
      progress: { knowledge: { current: 0 } },
    });
    run.progress.knowledge.current = 0;
    expect(isExhausted(at(arrival), run.progress)).toBe(false);
    expect(isExhausted(at(away), run.progress)).toBe(true);
  });

  it('REQ-DELVE-020 only the arrival hex of the first level is safe', () => {
    const { run, gate } = inside();
    run.progress.knowledge.current = 0;
    const record = run.progress.delves!.records[gate.id];
    const deep = { ...record.levels[0], index: 1 };
    record.levels = [{ ...record.levels[0], mapId: 'first-level' }, deep];
    record.currentLevel = 1;
    expect(isExhausted(run.world, run.progress)).toBe(true);
  });

  it('REQ-DELVE-020 coming back into an OPEN delve with the last Will, away from the exit, exhausts', () => {
    const { run, gate, docs } = inside();
    const away = { ...run.world, heroCoordinates: freeBeside(run.world).coordinates };
    docs.set(away.mapId, away);
    run.progress.knowledge.current = 2;
    const out = travel({ ...run, world: docs.get('silesia-1')! }, gate.coordinates);
    expect(out.destination.locationKey).toBe('camping');
    expect(out.progress.delves?.records[gate.id].status).toBe('CLOSED');
  });

  it('REQ-DELVE-020 500 seeds: the exit is always beside the arrival hex', () => {
    const surface = createServerWorld('silesia', 'silesia-1', SEED, HERO);
    const gate = entrance(surface, NORTH);
    for (let n = 0; n < 500; n += 1) {
      const { run } = game();
      const world = { ...surface, worldSeed: `surface-${n}` };
      const profile = DELVE_PROFILES[n % DELVE_PROFILES.length].id;
      const tile = world.map.tiles.find(
        ({ coordinates }) => coordinateKey(coordinates) === coordinateKey(gate.coordinates),
      )!;
      (tile.hexobject as { construction?: object }).construction = { delveProfileId: profile };
      const { destination } = travel({ ...run, world }, gate.coordinates);
      const exits = destination.map.tiles.filter(
        ({ hexobject }) => hexobject?.hexobjectKey === HEXOBJECT_KEYS.CAVE_EXIT,
      );
      expect(
        exits.some((exit) => hexDistance(exit.coordinates, destination.heroCoordinates!) === 1),
      ).toBe(true);
    }
  }, 120_000);
});
