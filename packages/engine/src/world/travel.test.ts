import { describe, expect, it, vi } from 'vitest';
import { emptyProgressState } from '../aggregates/progress-state';
import { leadsToDelve } from '../content/delves/validate-delves';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { emptyInventoryState } from '../inventory/inventory-state';
import { HEXOBJECT_KEYS, type THexobjectKey } from '../registry/hexobjects-registry';
import type { LocationKey } from '../registry/location-key';
import { hexDistance, getHexNeighbors } from '../utils/hex-utils';
import { type ServerWorld } from './server-world';
import { travelWorld, type TravelRun, type TravelVia } from './travel';
import * as contentAccessors from '../content/content-accessors';
import { EHexActionType } from '../enums/hex-action-type';
import { MapRegistry } from '../registry/world-map-registry';
import { installQuestEntrances } from '../quests/world-entrances';
import { NO_GEAR } from '../map/hero-fog-test-setup';
import { fixtureTokenId } from '../boards/token-ids-test-setup';
import { putTestToken, testGame } from './game-boards-test-setup';
import { tokenIdOn, tokenOn } from './token-commands';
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
  const spot = getHexNeighbors(world.heroCoordinates!).find((hex) => {
    const tile = world.map.tiles.find(
      (t) =>
        t.coordinates.columnIndex === hex.columnIndex && t.coordinates.rowIndex === hex.rowIndex,
    );
    return !!tile && tokenIdOn(world.map, tile) === null && tile.terrain === 'ground';
  })!;
  const tile = world.map.tiles.find(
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
  tile.isRevealed = true;
  return spot;
}

function standOnExit(world: ServerWorld) {
  const exit = world.map.tiles.find((tile) => tile.exit)!;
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
      mapId: outcome.destination.mapId,
      coordinates: outcome.destination.heroCoordinates,
    });
    expect(outcome.destination.map.tiles.some((t) => t.isRevealed)).toBe(true);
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
      expect(outcome.destination.heroCoordinates).toEqual({ columnIndex: 1, rowIndex });
      expect(startWorld.heroCoordinates).toEqual({ columnIndex: 16, rowIndex });
    },
  );

  it('refuses when the hero does not stand on an exit', () => {
    const startWorld = createServerWorld('silesia', 'silesia-1', SEED, HERO, NO_GEAR, testGame());
    expect(travelWorld(runOf(startWorld), EXIT)).toMatchObject({ ok: false, code: 'NOT_ON_EXIT' });
  });
});

describe('gate arrival with an active quest', () => {
  it.skip('arrives beside the Silesia camping door instead of the saved treasure-map position', () => {
    const startWorld = createServerWorld('camping', 'camp', SEED, HERO, NO_GEAR, testGame());
    const gate = placeBeside(startWorld, HEXOBJECT_KEYS.HOMELAND_GATE);
    const stored = createServerWorld('silesia', 'silesia-saved', SEED, HERO, NO_GEAR, testGame());
    const run = runOf(startWorld, { silesia: stored });
    run.progress.quests.active.push({ questId: 'seeker-1', progress: 0, state: 'active' });
    installQuestEntrances(stored, run.progress);
    const marker = stored.map.tiles.find(
      (tile) => (tokenIdOn(stored.map, tile) ?? undefined) === stored.questEntrances?.['seeker-1'],
    )!;
    const door = stored.map.tiles.find(
      (tile) =>
        tokenOn(stored.map, tile)?.hexobjectKey === MapRegistry.get('silesia').entryHexobjectKey,
    )!;
    const nearDoor = getHexNeighbors(door.coordinates);
    const saved = getHexNeighbors(marker.coordinates).find(
      (hex) =>
        !nearDoor.some(
          (entry) => entry.columnIndex === hex.columnIndex && entry.rowIndex === hex.rowIndex,
        ) &&
        stored.map.tiles.some(
          (tile) =>
            tile.coordinates.columnIndex === hex.columnIndex &&
            tile.coordinates.rowIndex === hex.rowIndex &&
            tokenIdOn(stored.map, tile) === null,
        ),
    )!;
    expect(saved).toBeDefined();
    teleportHero(stored, saved);
    const markerId = tokenOn(stored.map, marker)!.id;
    const outcome = travelWorld(run, { kind: 'gate', coordinates: gate });
    if (!outcome.ok) throw new Error(outcome.code);
    expect(nearDoor).toContainEqual(outcome.destination.heroCoordinates);
    expect(outcome.progress.presence?.coordinates).toEqual(outcome.destination.heroCoordinates);
    expect(outcome.destination.mapId).toBe('silesia-saved');
    expect(outcome.destination.questEntrances?.['seeker-1']).toBe(markerId);
    expect(tokenOn(stored.map, marker)?.id).toBe(markerId);
  });
});

describe('gate dimension relations', () => {
  it.skip('refuses an unauthored gate relation before charging Will or changing the world', () => {
    const world = createServerWorld('camping', 'camp', SEED, HERO, NO_GEAR, testGame());
    const spot = placeBeside(world, HEXOBJECT_KEYS.CAVE_ENTRANCE);
    const run = runOf(world);
    const before = structuredClone(run.progress);
    const tiles = world.map.toJSON();
    expect(travelWorld(run, { kind: 'gate', coordinates: spot })).toMatchObject({
      ok: false,
      code: 'DIMENSION_RELATION_FORBIDDEN',
    });
    expect(run.progress).toEqual(before);
    expect(world.map.toJSON()).toEqual(tiles);
  });
});

describe('a gate on the server', () => {
  it.skip('enters a world configured entirely through its action destination', () => {
    const getMeta = contentAccessors.getMeta;
    const spy = vi.spyOn(contentAccessors, 'getMeta').mockImplementation((key) => {
      const meta = getMeta(key);
      if (key !== HEXOBJECT_KEYS.CAVE_ENTRANCE || meta.enter?.type !== 'WORLD') return meta;
      return {
        ...meta,
        enter: undefined,
        actions: {
          ...meta.actions,
          [EHexActionType.ENTER]: {
            ...meta.actions![EHexActionType.ENTER]!,
            destination: meta.enter,
          },
        },
      };
    });
    try {
      const world = createServerWorld('silesia', 'map', SEED, HERO, NO_GEAR, testGame());
      const coordinates = placeBeside(world, HEXOBJECT_KEYS.CAVE_ENTRANCE);
      const outcome = travelWorld(runOf(world), { kind: 'gate', coordinates });
      expect(outcome.ok).toBe(true);
      if (!outcome.ok) throw new Error(outcome.code);
      expect(outcome.destination.locationKey).toBe('cave');
      expect(outcome.progress.knowledge.current).toBe(48);
    } finally {
      spy.mockRestore();
    }
  });
  it('refuses a hidden gate without spending Will or changing presence', () => {
    const world = createServerWorld('silesia', 'map', SEED, HERO, NO_GEAR, testGame());
    const spot = placeBeside(world, HEXOBJECT_KEYS.CAVE_ENTRANCE);
    world.map.tiles.find(
      (tile) =>
        tokenOn(world.map, tile)?.hexobjectKey === HEXOBJECT_KEYS.CAVE_ENTRANCE &&
        tile.coordinates.columnIndex === spot.columnIndex &&
        tile.coordinates.rowIndex === spot.rowIndex,
    )!.isRevealed = false;
    const run = runOf(world);
    const before = structuredClone(run.progress);
    expect(travelWorld(run, { kind: 'gate', coordinates: spot })).toMatchObject({
      ok: false,
      code: 'HIDDEN',
    });
    expect(run.progress).toEqual(before);
  });
  it.skip('charges the Will printed on the gate, opens the delve and leaves a static board as it is', () => {
    const startWorld = createServerWorld('silesia', 'silesia-1', SEED, HERO, NO_GEAR, testGame());
    const spot = placeBeside(startWorld, HEXOBJECT_KEYS.CAVE_ENTRANCE);
    const stored = createServerWorld('cave', 'cave-1', SEED, HERO, NO_GEAR, testGame());
    const outcome = travelWorld(runOf(startWorld, { cave: stored }), {
      kind: 'gate',
      coordinates: spot,
    });
    if (!outcome.ok) throw new Error(outcome.code);
    expect(outcome.progress.knowledge.current).toBe(48);
    expect(outcome.destination.mapId).not.toBe('cave-1');
    expect(outcome.destination.locationKey).toBe('cave');
    expect(outcome.removed).toEqual([]);
  });

  it.skip('counts a trip each time the hero enters the cave, and never when he leaves it', () => {
    const startWorld = createServerWorld('silesia', 'silesia-1', SEED, HERO, NO_GEAR, testGame());
    const spot = placeBeside(startWorld, HEXOBJECT_KEYS.CAVE_ENTRANCE);
    const run = runOf(startWorld, {
      cave: createServerWorld('cave', 'cave-1', SEED, HERO, NO_GEAR, testGame()),
    });
    run.progress.trips = 3;
    const entered = travelWorld(run, { kind: 'gate', coordinates: spot });
    if (!entered.ok) throw new Error(entered.code);
    expect(entered.progress.trips).toBe(4);
    expect(run.progress.trips).toBe(3);

    const cave = createServerWorld('cave', 'cave-2', SEED, HERO, NO_GEAR, testGame());
    const exit = placeBeside(cave, HEXOBJECT_KEYS.CAVE_EXIT);
    const back = runOf(cave);
    back.progress.trips = 4;
    const left = travelWorld(back, { kind: 'gate', coordinates: exit });
    if (!left.ok) throw new Error(left.code);
    expect(left.progress.trips).toBe(4);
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
        coordinates: { columnIndex: 0, rowIndex: 0 },
      }),
    ).toMatchObject({ ok: false, code: 'NOT_A_GATE' });
  });

  it.skip('leaves a dungeon for free and creates no other one, cleared or not', () => {
    const cave = createServerWorld('cave', 'cave-1', SEED, HERO, NO_GEAR, testGame());
    const spot = placeBeside(cave, HEXOBJECT_KEYS.CAVE_EXIT);
    const grave = placeBeside(cave, HEXOBJECT_KEYS.GRAVE);
    expect(grave).toBeDefined();
    const outcome = travelWorld(runOf(cave), { kind: 'gate', coordinates: spot });
    if (!outcome.ok) throw new Error(outcome.code);
    expect(outcome.progress.knowledge.current).toBe(50);
    expect(outcome.destination.locationKey).toBe('silesia');
    expect(outcome.removed).toEqual(['cave-1']);
  });
});

describe('reciprocal gate arrivals', () => {
  it.skip.each(['exit-0', 'exit-1', 'exit-2', 'exit-3', 'exit-4'])(
    'returns from the cave beside the cave entrance rather than the general Silesia entry (%s)',
    (seed) => {
      const cave = createServerWorld('cave', 'cave-return', SEED, HERO, NO_GEAR, testGame());
      const exit = placeBeside(cave, HEXOBJECT_KEYS.CAVE_EXIT);
      const silesia = createServerWorld(
        'silesia',
        'silesia-return',
        seed,
        HERO,
        NO_GEAR,
        testGame(),
      );
      const entrance = silesia.map.tiles.find(
        (tile) => tokenOn(silesia.map, tile)?.hexobjectKey === HEXOBJECT_KEYS.CAVE_ENTRANCE,
      )!.coordinates;
      const outcome = travelWorld(runOf(cave, { silesia }), { kind: 'gate', coordinates: exit });
      if (!outcome.ok) throw new Error(outcome.code);
      expect(hexDistance(outcome.destination.heroCoordinates!, entrance)).toBe(1);
      expect(outcome.progress.presence?.coordinates).toEqual(outcome.destination.heroCoordinates);
    },
  );
});
