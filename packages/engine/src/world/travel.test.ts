import { hideCells, isExplored, exploreCells } from './exploration-test-setup';
import { heroCellOf } from './hero-presence';
import { describe, expect, it } from 'vitest';
import { emptyProgressState } from '../aggregates/progress-state';
import { leadsToDelve } from '../content/delves/validate-delves';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { emptyInventoryState } from '../inventory/inventory-state';
import { HEXOBJECT_KEYS, type THexobjectKey } from '../registry/hexobjects-registry';
import type { LocationKey } from '../registry/location-key';
import { getHexNeighbors } from '../utils/hex-utils';
import { type ServerWorld } from './server-world';
import { travelWorld, type TravelRun, type TravelVia } from './travel';

import { NO_GEAR } from './hero-sight-test-setup';
import { fixtureTokenId } from './token-ids-test-setup';
import { putTestToken, testGame } from './game-boards-test-setup';
import { tokenIdOn } from './token-commands';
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

function placeBeside(world: ServerWorld, key: THexobjectKey) {
  const spot = getHexNeighbors(heroCellOf(world)!).find((hex) => {
    const tile = world.map.cells.find(
      (t) =>
        t.coordinates.columnIndex === hex.columnIndex && t.coordinates.rowIndex === hex.rowIndex,
    );
    return !!tile && tokenIdOn(world.map, tile) === null && tile.cellType === 'ground';
  })!;
  const tile = world.map.cells.find(
    (t) =>
      t.coordinates.columnIndex === spot.columnIndex && t.coordinates.rowIndex === spot.rowIndex,
  )!;
  putTestToken(
    world.map,
    tile,
    HexObjectFactory.create(
      fixtureTokenId(key, spot),
      key,
      leadsToDelve(key) ? { delveProfileId: 'silesia-cave-north' } : undefined,
    ),
  );
  exploreCells(world.map, tile.coordinates);
  return spot;
}

function standOnExit(world: ServerWorld) {
  const exit = world.map.cells.find((tile) => tile.mapConnector)!;
  teleportHero(world, { ...exit.coordinates });
}

const EXIT: TravelVia = { kind: 'exit' };

describe('a crossing of the board edge on the server', () => {
  it('moves the hero to the neighbouring board, remembers where he rested and sets his presence', () => {
    const startWorld = createServerWorld('silesia', 'silesia-1', SEED, HERO, NO_GEAR, testGame());
    standOnExit(startWorld);
    const outcome = travelWorld(runOf(startWorld), EXIT);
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
      const outcome = travelWorld(runOf(startWorld), EXIT);
      if (!outcome.ok) throw new Error(outcome.code);
      expect(outcome.destination.locationKey).toBe('silesia-east');
      expect(heroCellOf(outcome.destination)).toEqual({ columnIndex: 1, rowIndex });
      expect(startWorld.returnHex).toEqual({ columnIndex: 16, rowIndex });
    },
  );

  it('refuses when the hero does not stand on an exit', () => {
    const startWorld = createServerWorld('silesia', 'silesia-1', SEED, HERO, NO_GEAR, testGame());
    expect(travelWorld(runOf(startWorld), EXIT)).toMatchObject({ ok: false, code: 'NOT_ON_EXIT' });
  });
});

describe('a gate on the server', () => {
  it('refuses a hidden gate without spending Will or changing presence', () => {
    const world = createServerWorld('silesia', 'map', SEED, HERO, NO_GEAR, testGame());
    const spot = placeBeside(world, HEXOBJECT_KEYS.CAVE_ENTRANCE);
    hideCells(world.map, spot);
    const run = runOf(world);
    const before = structuredClone(run.progress);
    expect(travelWorld(run, { kind: 'gate', coordinates: spot })).toMatchObject({
      ok: false,
      code: 'HIDDEN',
    });
    expect(run.progress).toEqual(before);
  });

  it('refuses with too little Will and a hex that is no gate', () => {
    const startWorld = createServerWorld('silesia', 'silesia-1', SEED, HERO, NO_GEAR, testGame());
    const spot = placeBeside(startWorld, HEXOBJECT_KEYS.CAVE_ENTRANCE);
    const poor = runOf(startWorld);
    poor.progress.knowledge.current = 1;
    expect(travelWorld(poor, { kind: 'gate', coordinates: spot })).toMatchObject({
      ok: false,
      code: 'ACTION_REJECTED',
    });
    expect(
      travelWorld(runOf(startWorld), {
        kind: 'gate',
        coordinates: heroCellOf(startWorld)!,
      }),
    ).toMatchObject({ ok: false, code: 'NOT_A_GATE' });
  });

  it('REQ-GATE-032 a cell outside the board answers HIDDEN', () => {
    const world = createServerWorld('silesia', 'map', SEED, HERO, NO_GEAR, testGame());
    const outside = { columnIndex: 0, rowIndex: 0 };

    const outcome = travelWorld(runOf(world), { kind: 'gate', coordinates: outside });

    expect(world.map.tileAt(outside)).toBeUndefined();
    expect(outcome).toMatchObject({ ok: false, code: 'HIDDEN' });
  });

  it('REQ-GATE-032 a cell under fog gives one answer with and without a portal', () => {
    const world = createServerWorld('silesia', 'map', SEED, HERO, NO_GEAR, testGame());
    const spot = placeBeside(world, HEXOBJECT_KEYS.CAMPING_ENTRANCE);
    hideCells(world.map, spot);
    const withPortal = travelWorld(runOf(world), { kind: 'gate', coordinates: spot });
    putTestToken(world.map, world.map.tileAt(spot)!, null);

    const withoutPortal = travelWorld(runOf(world), { kind: 'gate', coordinates: spot });

    expect(withPortal).toMatchObject({ ok: false, code: 'HIDDEN' });
    expect(withoutPortal).toEqual(withPortal);
  });
});
