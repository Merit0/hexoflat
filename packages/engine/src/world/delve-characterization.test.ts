import { describe, expect, it, vi } from 'vitest';
import { emptyProgressState, type ProgressState } from '../aggregates/progress-state';
import { leadsToDelve } from '../content/delves/validate-delves';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { trackGameDay } from '../game-day/game-day';
import { emptyInventoryState } from '../inventory/inventory-state';
import { willCapacityOf } from '../knowledge/math';
import { HEXOBJECT_KEYS, type THexobjectKey } from '../registry/hexobjects-registry';
import type { LocationKey } from '../registry/location-key';
import { coordinateKey, getHexNeighbors } from '../utils/hex-utils';
import { respawnWorld } from './respawn-world';
import { type ServerWorld } from './server-world';
import { createServerWorld } from './hero-presence-test-setup';
import { travelWorld, type TravelRun } from './travel';
import { stepWorld } from './world-commands';
import { NO_GEAR } from '../map/hero-fog-test-setup';
import { fixtureTokenId } from '../boards/token-ids-test-setup';
import { putTestToken, testGame } from './game-boards-test-setup';
import { tokenIdOn } from './token-commands';

const HERO = 'hero-1';
const SEED = 'seed';

function runOf(world: ServerWorld, stored: Partial<Record<LocationKey, ServerWorld>> = {}) {
  const create = vi.fn((key: LocationKey) =>
    createServerWorld(key, `fresh-${key}`, SEED, HERO, NO_GEAR, testGame()),
  );
  const run: TravelRun = {
    world,
    progress: emptyProgressState(HERO),
    inventory: emptyInventoryState(HERO),
    heroId: HERO,
    now: 1_000,
    loadStored: (key) => stored[key] ?? null,
    loadById: () => null,
    create,
    game: testGame(),
  };
  return { run, create };
}

function freeBeside(world: ServerWorld) {
  return world.map.tiles.find(
    (tile) =>
      getHexNeighbors(world.heroCoordinates!).some(
        (hex) => coordinateKey(hex) === coordinateKey(tile.coordinates),
      ) &&
      tokenIdOn(world.map, tile) === null &&
      tile.terrain === 'ground',
  )!;
}

function placeBeside(world: ServerWorld, key: THexobjectKey) {
  const tile = freeBeside(world);
  putTestToken(
    world.map,
    tile,
    HexObjectFactory.create(
      fixtureTokenId(key, tile.coordinates),
      key,
      leadsToDelve(key) ? { delveProfileId: 'silesia-cave-north' } : undefined,
    ),
  );
  tile.isRevealed = true;
  return tile.coordinates;
}

function spent(progress: ProgressState, amount: number, reason = 'step') {
  return trackGameDay(
    progress,
    {
      progress,
      events: [{ type: 'WILL_SPENT', payload: { heroId: HERO, amount, reason } }],
    },
    1_000,
  ).progress;
}

describe('characterization: the cave', () => {
  it.skip('leaving the cave creates no cave and seals nothing (D2a: only ENTER_DELVE creates a cave, CLOSED replaced the 60 s seal)', () => {
    const cave = createServerWorld('cave', 'cave-1', SEED, HERO, NO_GEAR, testGame());
    const spot = placeBeside(cave, HEXOBJECT_KEYS.CAVE_EXIT);
    placeBeside(cave, HEXOBJECT_KEYS.GRAVE);
    const { run, create } = runOf(cave, {
      silesia: createServerWorld('silesia', 'silesia-1', SEED, HERO, NO_GEAR, testGame()),
    });
    const out = travelWorld(run, { kind: 'gate', coordinates: spot });
    if (!out.ok) throw new Error(out.code);
    expect(create).not.toHaveBeenCalled();
    expect(out.removed).toEqual(['cave-1']);
    expect(out.progress.knowledge.current).toBe(50);
  });

  it.skip('respawn after death creates no cave and leaves one heart (D2a: only ENTER_DELVE creates a cave)', () => {
    const cave = createServerWorld('cave', 'cave-1', SEED, HERO, NO_GEAR, testGame());
    const camp = createServerWorld('camping', 'camp-1', SEED, HERO, NO_GEAR, testGame());
    const { run, create } = runOf(cave, { camping: camp });
    run.progress.health.current = 0;
    const out = respawnWorld(run);
    if (!out.ok) throw new Error(out.code);
    expect(create).not.toHaveBeenCalled();
    expect(out.removed).toEqual(['cave-1']);
    expect(out.progress.health.current).toBe(1);
    expect(out.events.map(({ type }) => type)).toEqual(['HERO_RESPAWNED']);
  });

  it.skip('travel into the cave opens the delve of the entrance for 2 Will and counts a trip (D2a: the stored cave belongs to no entrance)', () => {
    const silesia = createServerWorld('silesia', 'silesia-1', SEED, HERO, NO_GEAR, testGame());
    const spot = placeBeside(silesia, HEXOBJECT_KEYS.CAVE_ENTRANCE);
    const { run, create } = runOf(silesia, {
      cave: createServerWorld('cave', 'cave-1', SEED, HERO, NO_GEAR, testGame()),
    });
    const out = travelWorld(run, { kind: 'gate', coordinates: spot });
    if (!out.ok) throw new Error(out.code);
    expect(create).not.toHaveBeenCalled();
    expect(out.destination.mapId).not.toBe('cave-1');
    expect(out.progress.knowledge.current).toBe(48);
    expect(out.progress.trips).toBe(1);
    expect(out.events.at(-1)?.type).toBe('WORLD_TRAVELLED');
  });
});

describe('characterization: zero Will in a cave that belongs to no delve', () => {
  function lastStep(will: number) {
    const cave = createServerWorld('cave', 'cave-1', SEED, HERO, NO_GEAR, testGame());
    const { run } = runOf(cave);
    run.progress.knowledge.current = will;
    return stepWorld(run, freeBeside(cave).coordinates);
  }

  it.skip('the step that spends the last Will leaves the hero in the cave', () => {
    const out = lastStep(1);
    if (!out.ok) throw new Error(out.code);
    expect(out.progress.knowledge.current).toBe(0);
    expect(out.world.locationKey).toBe('cave');
    expect(out.events.map(({ type }) => type)).not.toContain('HERO_RESPAWNED');
  });

  it.skip('a step at zero Will is refused and the hero stays stuck', () => {
    expect(lastStep(0)).toMatchObject({ ok: false, code: 'INSUFFICIENT_WILL' });
  });

  it.skip('the exit works at zero Will', () => {
    const cave = createServerWorld('cave', 'cave-1', SEED, HERO, NO_GEAR, testGame());
    const spot = placeBeside(cave, HEXOBJECT_KEYS.CAVE_EXIT);
    const { run } = runOf(cave);
    run.progress.knowledge.current = 0;
    const out = travelWorld(run, { kind: 'gate', coordinates: spot });
    expect(out.ok && out.progress.presence?.locationKey).toBe('silesia');
  });
});

describe('characterization: the end of a game day and the Will capacity', () => {
  it('500 spent Will end the day on the next command and every reason counts (D2a, Q1: was 150 without combat boost and equipment)', () => {
    const progress = emptyProgressState(HERO);
    const started = spent(progress, 419);
    const boosted = spent(started, 40, 'combat-boost');
    expect(boosted.day?.willSpent).toBe(459);
    const geared = spent(boosted, 40, 'equipment');
    expect(geared.day).toMatchObject({ id: 1, willSpent: 499 });
    const reached = spent(geared, 1);
    expect(reached.day).toMatchObject({ id: 1, willSpent: 500 });
    expect(spent(reached, 1).day).toMatchObject({ id: 2, willSpent: 1 });
  });

  it('the capacity is the sum of the base and every bonus, at most 500 (D2a, R20: had no cap)', () => {
    const modifiers = [300, 250].map((additionalCapacity, index) => ({
      source: `gear-${index}`,
      additionalCapacity,
    }));
    expect(willCapacityOf(modifiers)).toBe(500);
  });
});
