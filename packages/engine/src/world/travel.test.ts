import { isExplored } from './exploration-test-setup';
import { heroCellOf } from './hero-presence';
import { describe, expect, it } from 'vitest';
import { emptyProgressState } from '../aggregates/progress-state';
import { emptyInventoryState } from '../inventory/inventory-state';
import type { LocationKey } from '../registry/location-key';
import { type ServerWorld } from './server-world';
import { travelWorld, type TravelRun } from './travel';
import { NO_GEAR } from './hero-sight-test-setup';
import { testGame } from './game-boards-test-setup';
import { createServerWorld, teleportHero } from './hero-presence-test-setup';

const HERO = 'hero-1';
const SEED = 'seed';

function runOf(
  world: ServerWorld,
  stored: Partial<Record<LocationKey, ServerWorld>> = {},
  now = 1_000,
): TravelRun {
  return {
    world,
    progress: emptyProgressState(HERO),
    inventory: emptyInventoryState(HERO),
    heroId: HERO,
    now,
    loadStored: (key) => stored[key] ?? null,
    loadById: () => null,
    create: (key) => createServerWorld(key, `fresh-${key}-${now}`, SEED, HERO, NO_GEAR, testGame()),
    game: testGame(),
  };
}

function standOnExit(world: ServerWorld) {
  const exit = world.map.cells.find((tile) => tile.mapConnector)!;
  teleportHero(world, { ...exit.coordinates });
}

describe('a crossing of the board edge on the server', () => {
  it('moves the hero to the neighbouring board, remembers where he rested and sets his presence', () => {
    const startWorld = createServerWorld('silesia', 'silesia-1', SEED, HERO, NO_GEAR, testGame());
    standOnExit(startWorld);
    const outcome = travelWorld(runOf(startWorld));
    if (!outcome.ok) throw new Error(outcome.code);
    expect(outcome.destination.locationKey).not.toBe('silesia');
    expect(outcome.progress.presence).toMatchObject({
      locationKey: outcome.destination.locationKey,
      mapId: outcome.destination.map.id,
      coordinates: heroCellOf(outcome.destination),
    });
    expect(
      outcome.destination.map.cells.some((t) => isExplored(outcome.destination.map, t.coordinates)),
    ).toBe(true);
    expect(outcome.removed).toEqual([]);
    expect(outcome.progress.trips).toBe(0);
    expect(outcome.events.map((e) => e.type)).toContain('WORLD_TRAVELLED');
  });

  it.each([7, 8, 9])(
    'REQ-BOARD-013 from the east passage hex on row %i the hero goes on along the same row and rests behind it',
    (rowIndex) => {
      const startWorld = createServerWorld('silesia', 'silesia-1', SEED, HERO, NO_GEAR, testGame());
      teleportHero(startWorld, { columnIndex: 17, rowIndex });
      const outcome = travelWorld(runOf(startWorld));
      if (!outcome.ok) throw new Error(outcome.code);
      expect(outcome.destination.locationKey).toBe('silesia-east');
      expect(heroCellOf(outcome.destination)).toEqual({ columnIndex: 1, rowIndex });
      expect(startWorld.returnHex).toEqual({ columnIndex: 16, rowIndex });
    },
  );

  it('refuses when the hero does not stand on an exit', () => {
    const startWorld = createServerWorld('silesia', 'silesia-1', SEED, HERO, NO_GEAR, testGame());
    expect(travelWorld(runOf(startWorld))).toMatchObject({ ok: false, code: 'NOT_ON_EXIT' });
  });
});
