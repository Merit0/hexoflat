import { describe, expect, it } from 'vitest';
import { drawnDelveEntrances } from '../content/boards/delve-entrance-spots';
import { DELVE_PROFILES, delveProfileOf } from '../content/delves';
import { EHexActionType } from '../enums/hex-action-type';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { coordinateKey, getHexNeighbors, hexDistance } from '../utils/hex-utils';
import {
  HERO,
  NORTH,
  SEED,
  WEST,
  entrance,
  freeBeside,
  game,
  inside,
  place,
  travel,
  types,
} from './delve-world-test-setup';
import { leaveLostLevel, respawnWorld } from './respawn-world';
import { worldDropContext } from './server-world';
import { travelWorld, type TravelRun } from './travel';
import { actWorld, stepWorld, tickWorld } from './world-commands';
import { NO_GEAR } from '../map/hero-fog-test-setup';
import { testGame } from './game-boards-test-setup';
import { tokenIdOn, tokenOn } from './token-commands';
import { createServerWorld, teleportHero, withTestHeroBack } from './hero-presence-test-setup';

describe('REQ-DELVE-003 the entrances of one location', () => {
  it.skip('REQ-DELVE-003 two entrances open two caves with their own map and tier', () => {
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
  it.skip('REQ-DELVE-004 entering an OPEN delve again shows the same map and the saved hero hex', () => {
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

  it.skip('REQ-DELVE-004 leaving through the entrance costs 0 Will and works at zero Will', () => {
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

  it.skip('REQ-DELVE-004 an entrance with too little Will opens nothing', () => {
    const { run } = game();
    const { coordinates } = entrance(run.world, NORTH);
    run.progress.knowledge.current = 1;
    const out = travelWorld(run, { kind: 'gate', coordinates });
    expect(out.ok).toBe(false);
    expect(types(out)).not.toContain('DELVE_OPENED');
    expect(run.progress.delves).toBeUndefined();
  });

  it.skip('REQ-DELVE-004 death closes the delve and respawn builds no cave', () => {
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
  it.skip('REQ-DELVE-005 refuses with the day number and charges nothing, then opens again', () => {
    const { run, gate, docs } = inside();
    run.progress.health.current = 0;
    const dead = respawnWorld(run);
    if (!dead.ok) throw new Error(dead.code);
    const outside: TravelRun = {
      ...run,
      world: withTestHeroBack(docs.get('silesia-1')!),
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

describe('REQ-DELVE-004 the way home from a delve', () => {
  it.skip('REQ-DELVE-004 leaving puts the hero beside the entrance used, not beside the first one', () => {
    for (const { hex, profileId } of drawnDelveEntrances('silesia')) {
      const table = game();
      const { run, save } = table;
      teleportHero(
        run.world,
        getHexNeighbors(hex).find((near) =>
          run.world.map.tiles.some(
            (tile) =>
              coordinateKey(tile.coordinates) === coordinateKey(near) &&
              tokenIdOn(run.world.map, tile) === null &&
              tile.terrain === 'ground',
          ),
        ),
      );
      for (const tile of run.world.map.tiles) tile.isRevealed = true;
      const entered = travel(run, hex);
      expect(worldDropContext(entered.destination).mapTier).toBe(delveProfileOf(profileId).tier);
      save(entered.destination);
      teleportHero(run.world, { columnIndex: 2, rowIndex: 9 });
      const back: TravelRun = { ...run, world: entered.destination, progress: entered.progress };
      const left = travel(back, place(entered.destination, HEXOBJECT_KEYS.CAVE_EXIT));
      expect(hexDistance(left.destination.heroCoordinates!, hex)).toBe(1);
      expect(left.removed).toEqual([entered.destination.mapId]);
      expect(left.progress.presence?.coordinates).toEqual(left.destination.heroCoordinates);
    }
  });

  it.skip('REQ-DELVE-004 entering and dying release exactly the levels of their own delve', () => {
    const { run, out } = inside();
    expect(out.removed).toEqual([]);
    const dead = respawnWorld(run);
    expect(dead.ok && dead.removed).toEqual([run.world.mapId]);
  });

  it.skip('REQ-DELVE-004 an OPEN delve whose level is lost releases the lost level and opens a new one', () => {
    const { run, gate, docs, out } = inside();
    docs.delete(out.destination.mapId);
    const again = travel({ ...run, world: docs.get('silesia-1')! }, gate.coordinates);
    expect(again.removed).toEqual([out.destination.mapId]);
    expect(again.destination.mapId).not.toBe(out.destination.mapId);
  });
});

describe('a cave of an older save that no delve holds', () => {
  function legacy() {
    const { run } = game();
    const world = createServerWorld('cave', 'legacy-cave', 'seed', HERO, NO_GEAR, testGame());
    return { ...run, world };
  }

  it.skip('is removed when the hero leaves it through its exit', () => {
    const run = legacy();
    const left = travel(run, place(run.world, HEXOBJECT_KEYS.CAVE_EXIT));
    expect(left.destination.locationKey).toBe('silesia');
    expect(left.removed).toEqual(['legacy-cave']);
  });

  it.skip('is removed when the hero dies in it', () => {
    const dead = respawnWorld(legacy());
    expect(dead.ok && dead.removed).toEqual(['legacy-cave']);
  });
});

describe('a level whose document is lost', () => {
  it.skip('frees its delve and moves the hero to the camp, and only its own delve', () => {
    const { run, gate } = inside();
    const camp = createServerWorld('camping', 'camp-1', 'seed', HERO, NO_GEAR, testGame());
    const home = leaveLostLevel(run.progress, camp, run.inventory);
    expect(home.progress.presence).toMatchObject({ locationKey: 'camping', mapId: 'camp-1' });
    expect(home.progress.delves?.records[gate.id]).toBeUndefined();
    expect(home.events).toMatchObject([{ type: 'DELVE_FREED', payload: { reason: 'LEVEL_LOST' } }]);
    expect(home.removed).toEqual([run.world.mapId]);
    expect(home.progress.health).toEqual(run.progress.health);
    expect(home.progress.knowledge).toEqual(run.progress.knowledge);
  });
});

describe('REQ-DELVE-020 zero Will inside a delve', () => {
  it.skip('REQ-DELVE-020 the step that spends the last Will leaves the hero where he stepped', () => {
    const { run, gate } = inside();
    run.progress.knowledge.current = 1;
    const target = freeBeside(run.world).coordinates;
    const out = stepWorld(run, target);
    if (!out.ok) throw new Error(out.code);
    expect(out.progress.knowledge.current).toBe(0);
    expect(out.world.heroCoordinates).toEqual(target);
    expect(out.world.mapId).toBe(run.world.mapId);
    expect(out.progress.delves?.records[gate.id].status).toBe('OPEN');
    expect(types(out)).not.toEqual(expect.arrayContaining(['DELVE_CLOSED']));
    expect(types(out)).not.toEqual(expect.arrayContaining(['HERO_RESPAWNED']));
  });

  it.skip('REQ-DELVE-020 a step and an action at zero Will are refused and change nothing', () => {
    const { run } = inside();
    const squad = place(run.world, HEXOBJECT_KEYS.SKELETON_PACK);
    run.progress.knowledge.current = 0;
    const before = structuredClone(run.progress);
    const hex = { ...run.world.heroCoordinates! };
    expect(stepWorld(run, freeBeside(run.world).coordinates)).toMatchObject({
      ok: false,
      code: 'INSUFFICIENT_WILL',
    });
    const attack = actWorld(run, {
      heroId: HERO,
      coordinates: squad,
      actionType: EHexActionType.ATTACK,
      toolKey: HEXOBJECT_KEYS.HAND,
      now: 1_000,
    });
    expect(attack.ok).toBe(false);
    expect(types(attack)).toContain('WILL_REJECTED');
    expect(run.progress).toEqual(before);
    expect(run.world.heroCoordinates).toEqual(hex);
  });

  it.skip('REQ-DELVE-020 a tick at zero Will neither moves the hero nor closes the delve', () => {
    const { run, gate } = inside();
    run.progress.knowledge.current = 0;
    const out = tickWorld(run);
    if (!out.ok) throw new Error(out.code);
    expect(out.world.heroCoordinates).toEqual(run.world.heroCoordinates);
    expect(out.progress.delves?.records[gate.id].status).toBe('OPEN');
    expect(types(out)).toEqual(['WORLD_TICKED']);
  });

  it.skip('REQ-DELVE-020 entering and coming back with the last Will keeps the hero inside', () => {
    const { run, save, docs } = game();
    const gate = entrance(run.world, NORTH);
    run.progress.knowledge.current = 2;
    const first = travel(run, gate.coordinates);
    expect(first.destination.locationKey).toBe('cave');
    expect(first.progress.knowledge.current).toBe(0);
    save({
      ...first.destination,
      heroCoordinates: freeBeside(first.destination).coordinates,
    });
    first.progress.knowledge.current = 2;
    const again = travel(
      { ...run, world: docs.get('silesia-1')!, progress: first.progress },
      gate.coordinates,
    );
    expect(again.destination.mapId).toBe(first.destination.mapId);
    expect(again.progress.knowledge.current).toBe(0);
    expect(again.progress.delves?.records[gate.id].status).toBe('OPEN');
  });

  it.skip('REQ-DELVE-020 the exit is free at zero Will, so nobody is locked in', () => {
    const { run } = inside();
    run.progress.knowledge.current = 0;
    const left = travel(run, place(run.world, HEXOBJECT_KEYS.CAVE_EXIT));
    expect(left.destination.locationKey).toBe('silesia');
    expect(left.progress.knowledge.current).toBe(0);
  });

  it.skip('REQ-DELVE-020 500 seeds: the exit is always beside the arrival hex', () => {
    const surface = createServerWorld('silesia', 'silesia-1', SEED, HERO, NO_GEAR, testGame());
    const gate = entrance(surface, NORTH);
    for (let n = 0; n < 500; n += 1) {
      const { run } = game();
      const world = { ...surface, worldSeed: `surface-${n}` };
      const profile = DELVE_PROFILES[n % DELVE_PROFILES.length].id;
      const tile = world.map.tiles.find(
        ({ coordinates }) => coordinateKey(coordinates) === coordinateKey(gate.coordinates),
      )!;
      (tokenOn(world.map, tile) as { construction?: object }).construction = {
        delveProfileId: profile,
      };
      const { destination } = travel({ ...run, world }, gate.coordinates);
      const exits = destination.map.tiles.filter(
        (tile) => tokenOn(destination.map, tile)?.hexobjectKey === HEXOBJECT_KEYS.CAVE_EXIT,
      );
      expect(
        exits.some((exit) => hexDistance(exit.coordinates, destination.heroCoordinates!) === 1),
      ).toBe(true);
    }
  }, 120_000);
});
