import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EDimension } from '../../dimensions/dimensions';
import { EHexActionType } from '../../enums/hex-action-type';
import type { IHexCoordinates } from '../../map/interfaces/hex-tile-config-interface';
import { NO_GEAR } from '../../map/hero-fog-test-setup';
import { HEXOBJECT_KEYS } from '../../registry/hexobjects-registry';
import type { LocationKey } from '../../registry/location-key';
import type { ServerWorld } from '../../world/server-world';
import { coordinateKey } from '../../utils/hex-utils';
import { formatBoardRow, parseBoardRows } from '../../boards/board-rows';
import type * as Catalogue from './board-catalogue';
import type { StaticBoardDrawing } from './schemas';
import { SILESIA_NORTH_BOARD } from './static/silesia-north';
import { tokenOn } from '../../world/token-commands';

const CATALOGUE = './board-catalogue';
const FAR_NORTH = 'far-north';
const HERO = 'hero-s6';

const FAR_NORTH_BOARD: StaticBoardDrawing = {
  id: FAR_NORTH,
  dimension: EDimension.EARTH,
  background: '/hex-assets/board-hexes/grass-hex.png',
  legend: {
    A: { hexobjectKey: 'tree', overrides: { regrowMs: 25000 } },
  },
  rows: [
    '^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^',
    ' ^ . . . . . . . . . . . . . . . . ^',
    '^ . . . . . . . . . . . . . . . . ^',
    ' ^ . . . . . . . . . . . . . . . . ^',
    '^ . . . . . . . . . . . . . . . . ^',
    ' ^ . . . . . . . . . . . . . . . . ^',
    '^ . . . . . . . . . . . . . . . . ^',
    ' ^ . . . . . . . . . . . . . . . . ^',
    '^ . . . . . . . . . . . . . . . . ^',
    ' ^ . . . . . . . . . . . . . . . . ^',
    '^ . . . . . . . . . . . . . . . . ^',
    ' ^ . . . . . . . . . . . . . . . . ^',
    '^ . . . . . . . . . . . . . . . . ^',
    ' ^ . . . . . . . . . . . . . . . . ^',
    '^ . . . . . . . . . A . . . . . . ^',
    ' ^ . . . . . . . . . . . . . . . . ^',
    '^ ^ ^ ^ ^ ^ ^ ^ ^ > ^ ^ ^ ^ ^ ^ ^ ^',
  ],
};

const NORTH_EXIT = { columnIndex: 9, rowIndex: 0 };
const NORTH_PASS = [1, 2, 3].map((rowIndex) => ({ columnIndex: 9, rowIndex }));
const SOUTH_EXIT = { columnIndex: 9, rowIndex: 16 };
const LANDING = { columnIndex: 9, rowIndex: 15 };
const LANDING_BACK = { columnIndex: 9, rowIndex: 1 };
const TREE = { columnIndex: 10, rowIndex: 14 };
const REGROW_MS = 25_000;
const CUT_MS = 60_000;

function withNorthExit(drawing: StaticBoardDrawing): StaticBoardDrawing {
  const grid = parseBoardRows(drawing.rows);
  for (const at of NORTH_PASS) grid[at.rowIndex][at.columnIndex] = '.';
  grid[NORTH_EXIT.rowIndex][NORTH_EXIT.columnIndex] = '>';
  return { ...drawing, rows: grid.map(formatBoardRow) };
}

type Rows = typeof Catalogue.BOARD_CATALOGUE;

function addFarNorth(rows: Rows, { surfaceBoard }: typeof Catalogue) {
  return {
    ...rows,
    'silesia-north': surfaceBoard('Silesia North', withNorthExit(SILESIA_NORTH_BOARD), {
      x: 0,
      y: -1,
    }),
    [FAR_NORTH]: surfaceBoard('Far North', FAR_NORTH_BOARD, { x: 0, y: -2 }),
  };
}

beforeEach(() => {
  vi.resetModules();
  vi.doMock(CATALOGUE, async (importOriginal) => {
    const original = await importOriginal<typeof Catalogue>();
    return { ...original, BOARD_CATALOGUE: addFarNorth(original.BOARD_CATALOGUE, original) };
  });
});

afterEach(() => vi.doUnmock(CATALOGUE));

async function engine() {
  const { openBoard } = await import('../../world/open-board');
  const { travelWorld } = await import('../../world/travel');
  const { actWorld, tickWorld } = await import('../../world/world-commands');
  const { serializeWorldDocument, deserializeWorldDocument } =
    await import('../../world/static-board-document');
  const { emptyProgressState } = await import('../../aggregates/progress-state');
  const { emptyInventoryState, mintItem } = await import('../../inventory/inventory-state');
  const { testItemToken } = await import('../../tokens/item-token-test-setup');
  const { testGame } = await import('../../world/game-boards-test-setup');
  const { createServerWorld, teleportHero } = await import('../../world/hero-presence-test-setup');
  return {
    testGame,
    teleportHero,
    createServerWorld,
    openBoard,
    travelWorld,
    actWorld,
    tickWorld,
    serializeWorldDocument,
    deserializeWorldDocument,
    emptyProgressState,
    emptyInventoryState,
    mintItem,
    testItemToken,
  };
}

type Engine = Awaited<ReturnType<typeof engine>>;
type TravelRun = Parameters<Engine['travelWorld']>[0];

const tileAt = (world: ServerWorld, at: IHexCoordinates) =>
  world.map.tiles.find((tile) => coordinateKey(tile.coordinates) === coordinateKey(at));

const revealedKeys = (world: ServerWorld) =>
  world.map.tiles
    .filter((tile) => tile.isRevealed)
    .map((tile) => coordinateKey(tile.coordinates))
    .sort();

function savedGame(api: Engine) {
  const store = new Map<string, unknown>();
  const save = (world: ServerWorld) =>
    store.set(world.locationKey, JSON.parse(JSON.stringify(api.serializeWorldDocument(world))));
  const load = (key: string, now: number, heroHere = false) => {
    const stored = store.get(key);
    if (stored === undefined) return null;
    const { mapId } = stored as { mapId: string };
    return api.openBoard(
      { kind: 'STORED', document: stored, now },
      { heroId: HERO, sight: NO_GEAR, game: api.testGame(), presence: heroHere ? { mapId } : null },
    );
  };
  const run = (world: ServerWorld, now: number): TravelRun => ({
    world,
    progress: api.emptyProgressState(HERO),
    inventory: api.emptyInventoryState(HERO),
    heroId: HERO,
    now,
    loadStored: (key: LocationKey) => load(key, now),
    loadById: () => null,
    create: (key: LocationKey) =>
      api.createServerWorld(key, `${key}-map`, 'seed', HERO, NO_GEAR, api.testGame()),
    game: api.testGame(),
  });
  return { save, load, run };
}

function cross(api: Engine, run: TravelRun): ServerWorld {
  const outcome = api.travelWorld(run, { kind: 'exit' });
  if (!outcome.ok) throw new Error(outcome.code);
  return outcome.destination;
}

function cutTree(api: Engine, run: TravelRun): ServerWorld {
  run.inventory.equip.weapon = {
    ...api.mintItem(run.inventory, HEXOBJECT_KEYS.AXE, 1),
    token: api.testItemToken(HERO, 'axe', HEXOBJECT_KEYS.AXE)!,
  };
  const started = api.actWorld(run, {
    heroId: HERO,
    coordinates: TREE,
    actionType: EHexActionType.CUT,
    toolKey: HEXOBJECT_KEYS.AXE,
    now: run.now,
  });
  if (!started.ok) throw new Error(started.code);
  const finished = api.tickWorld({ ...run, ...started, now: run.now + CUT_MS });
  if (!finished.ok) throw new Error(finished.code);
  return finished.world;
}

describe('BOARD-DOMAIN:S6 a static board added by drawing, catalogue row and atlas row', () => {
  it('BOARD-DOMAIN:S6 is a valid EARTH surface board north of silesia-north', async () => {
    const { LOCATION_KEYS, LOCATION_DIMENSIONS, boardRoleOf } =
      await import('../../registry/location-key');
    const { MapRegistry } = await import('../../registry/world-map-registry');
    const { STATIC_DRAWINGS } = await import('./index');
    const { BOARD_ATLAS, atlasNeighbour } = await import('./atlas');
    const { validateBoardContent } = await import('./validate-board-content');
    const { lintSeam } = await import('../../boards/board-seams');

    expect(LOCATION_KEYS).toContain(FAR_NORTH);
    expect(LOCATION_DIMENSIONS[FAR_NORTH as never]).toBe(EDimension.EARTH);
    expect(boardRoleOf(FAR_NORTH)).toBe('surface');
    expect(MapRegistry.get(FAR_NORTH as never)).toMatchObject({
      boardKind: 'STATIC',
      willZone: 'paid',
      fogPolicy: 'FOG',
      staticDrawing: FAR_NORTH_BOARD,
    });
    expect(STATIC_DRAWINGS.map(({ id }) => id)).toContain(FAR_NORTH);
    expect(BOARD_ATLAS[FAR_NORTH as never]).toEqual({ x: 0, y: -2 });
    expect(atlasNeighbour('silesia-north', 'N')).toBe(FAR_NORTH);
    expect(atlasNeighbour(FAR_NORTH, 'S')).toBe('silesia-north');
    const north = STATIC_DRAWINGS.find(({ id }) => id === 'silesia-north')!;
    expect(lintSeam(north, FAR_NORTH_BOARD, 'N')).toEqual([]);
    expect(() => validateBoardContent()).not.toThrow();
  });

  it.skip('BOARD-DOMAIN:S6 the hero crosses there and back, and progress survives save and load', async () => {
    const api = await engine();
    const game = savedGame(api);
    const cutAt = 2_000;
    const cutDone = cutAt + CUT_MS;

    const north = api.createServerWorld(
      'silesia-north',
      'north-map',
      'seed',
      HERO,
      NO_GEAR,
      api.testGame(),
    );
    api.teleportHero(north, { ...NORTH_EXIT });
    const farNorth = cross(api, game.run(north, 1_000));
    expect(farNorth.locationKey).toBe(FAR_NORTH);
    expect(farNorth.heroCoordinates).toEqual(LANDING);
    expect(tileAt(farNorth, TREE)!.isRevealed).toBe(true);

    const played = cutTree(api, game.run(farNorth, cutAt));
    expect(tokenOn(played.map, tileAt(played, TREE)!)).toBeNull();
    const timer = structuredClone(tileAt(played, TREE)!.resourceSpawner);
    const seen = revealedKeys(played);
    game.save(played);

    const reloaded = game.load(FAR_NORTH, cutDone + 1_000, true)!;
    expect(reloaded.heroCoordinates).toEqual(LANDING);
    expect(tokenOn(reloaded.map, tileAt(reloaded, TREE)!)).toBeNull();
    expect(tileAt(reloaded, TREE)!.resourceSpawner).toEqual(timer);
    expect(revealedKeys(reloaded)).toEqual(seen);

    api.teleportHero(reloaded, { ...SOUTH_EXIT });
    const back = cross(api, game.run(reloaded, cutDone + 2_000));
    expect(back.locationKey).toBe('silesia-north');
    expect(back.heroCoordinates).toEqual(LANDING_BACK);
    game.save(reloaded);

    api.teleportHero(back, { ...NORTH_EXIT });
    const again = cross(api, game.run(back, cutDone + 3_000));
    expect(again.locationKey).toBe(FAR_NORTH);
    expect(again.mapId).toBe(played.mapId);
    expect(again.heroCoordinates).toEqual(LANDING);
    expect(tokenOn(again.map, tileAt(again, TREE)!)).toBeNull();
    expect(revealedKeys(again)).toEqual(expect.arrayContaining(seen));

    const regrown = game.load(FAR_NORTH, cutDone + REGROW_MS)!;
    expect(tokenOn(regrown.map, tileAt(regrown, TREE)!)).toMatchObject({
      id: 'far-north:10:14',
      hexobjectKey: 'tree',
    });
  });
});
