import { describe, expect, it } from 'vitest';
import { lintStaticDrawing } from '../board-setup/board-linter';
import { serializeStaticBoardDrawing } from '../board-setup/static-board-serializer';
import { CELL_TYPE_IDS } from '../boards/cell-type';
import { TERRAIN, terrainFromSymbol } from '../boards/terrain';
import { runOf } from '../chests/chest-test-setup';
import { STATIC_DRAWINGS } from '../content/boards';
import { staticRecipe } from '../content/boards/recipes/static-recipe';
import type { StaticBoardDrawing } from '../content/boards/schemas';
import { EDimension } from '../dimensions/dimensions';
import type { ISerializedHexMap } from '../map/models/hex-map-model';
import { parseCoordinateKey } from '../utils/hex-utils';
import { projectWorldForClient } from './client-projection';
import { idsAt, put } from './drawn-token-test-setup';
import { exploreBoard } from './exploration-test-setup';
import { boardFromJson, croupierOf } from './game-boards';
import { testGame, testTokens } from './game-boards-test-setup';
import { heroCellOf } from './hero-presence';
import { teleportHero } from './hero-presence-test-setup';
import { NO_GEAR } from './hero-sight-test-setup';
import { openBoard } from './open-board';
import type { ServerWorld } from './server-world';
import { walkWorld } from './world-walk';
import { PLAIN_WALK } from './world-walk-test-setup';

const START = '1:0';
const STONE = '2:0';
const BEHIND = '3:0';
const MOUNTAIN = '4:0';
const STONE_BOARDS = ['silesia', 'silesia-north', 'silesia-south', 'silesia-east'];
const CORRIDOR: StaticBoardDrawing = {
  id: 'stone-probe',
  dimension: EDimension.EARTH,
  background: '/hex-assets/board-hexes/grass-hex.png',
  legend: {},
  rows: ['. . & . ^ ='],
};

function corridor(start = START): ServerWorld {
  const world = openBoard(
    {
      kind: 'RECIPE',
      locationKey: 'silesia',
      mapId: CORRIDOR.id,
      worldSeed: 'stone-seed',
      recipe: staticRecipe(CORRIDOR),
    },
    { heroId: 'hero-1', sight: NO_GEAR, game: testGame() },
  );
  teleportHero(world, parseCoordinateKey(start));
  return world;
}

function exploredCorridor(): ServerWorld {
  const world = corridor();
  exploreBoard(world.map);
  return world;
}

const walkTo = (world: ServerWorld, cell: string) =>
  walkWorld(runOf(world), parseCoordinateKey(cell), PLAIN_WALK);

const cellTypeAt = ({ map }: ServerWorld, cell: string) =>
  map.tileAt(parseCoordinateKey(cell))?.cellType;

const clientCellAt = (world: ServerWorld, cell: string) => {
  const { columnIndex, rowIndex } = parseCoordinateKey(cell);
  return projectWorldForClient(world, 'PLAYER').cells.find(
    ({ coordinates }) =>
      coordinates.columnIndex === columnIndex && coordinates.rowIndex === rowIndex,
  );
};

function expectBlocked(world: ServerWorld, cell: string): void {
  expect(walkTo(world, cell)).toMatchObject({ ok: false, code: 'NO_ROUTE' });
  expect(heroCellOf(world)).toEqual(parseCoordinateKey(START));
}

describe('REQ-RT-081 stone is a terrain that a drawing names with &', () => {
  it('REQ-RT-081 TERRAIN:stone is open floor that fog can hide', () => {
    expect(terrainFromSymbol('&')).toBe('stone');
    expect(TERRAIN.stone).toMatchObject({ passable: true, alwaysVisible: false });
  });

  it('REQ-RT-081 a drawing reads & as stone and keeps the terrain beside it', () => {
    expect(corridor().map.cells.map(({ cellType }) => cellType)).toEqual([
      'ground',
      'ground',
      'stone',
      'ground',
      'mountain',
      'water',
    ]);
  });

  it('REQ-RT-081 the linter and the serializer take & without a legend entry', () => {
    expect(lintStaticDrawing(CORRIDOR, 6, 1)).toEqual([]);
    expect(serializeStaticBoardDrawing(CORRIDOR)).toContain(`'${CORRIDOR.rows[0]}'`);
  });

  it('REQ-RT-081 a stored board gives the stone back', () => {
    const json = JSON.parse(JSON.stringify(corridor().map)) as ISerializedHexMap;
    const restored = boardFromJson(json, { id: 'restored', mapId: 'restored' }, testTokens());

    expect(restored.tileAt(parseCoordinateKey(STONE))?.cellType).toBe('stone');
  });

  it('REQ-RT-081 each board that draws stone gives & a placement', () => {
    for (const { id, rows, legend } of STATIC_DRAWINGS) {
      const drawsStone = STONE_BOARDS.includes(id);
      expect(rows.join('').includes('&'), id).toBe(drawsStone);
      expect('&' in legend, id).toBe(drawsStone);
    }
  });
});

describe('REQ-RT-083 fog hides stone until the hero sees it', () => {
  it('REQ-RT-083 a hidden stone cell sends no terrain, and sight reveals it', () => {
    const world = corridor('0:0');

    expect(clientCellAt(world, STONE)).toEqual({
      kind: 'hidden',
      coordinates: parseCoordinateKey(STONE),
    });
    expect(walkTo(world, STONE)).toMatchObject({ ok: false, code: 'TARGET_HIDDEN' });

    teleportHero(world, parseCoordinateKey(START));

    expect(clientCellAt(world, STONE)).toMatchObject({ kind: 'revealed', cellType: 'stone' });
  });
});

describe('REQ-RT-084 the hero walks on stone when no token blocks it', () => {
  it.each([STONE, BEHIND])(
    'REQ-RT-084 an explored empty stone cell lets the hero reach %s',
    (to) => {
      const world = exploredCorridor();

      expect(walkTo(world, to)).toMatchObject({ ok: true });
      expect(heroCellOf(world)).toEqual(parseCoordinateKey(to));
    },
  );

  it('REQ-RT-084 one boulder closes the stone cell and the way behind it', () => {
    const world = exploredCorridor();
    put(world, STONE, 'boulder', 1);

    expectBlocked(world, STONE);
    expectBlocked(world, BEHIND);
  });

  it('REQ-RT-084 five boulders block until the last one is removed, and the stone stays', () => {
    const world = exploredCorridor();
    put(world, STONE, 'boulder', 5);
    const boulders = idsAt(world, STONE);
    expect(boulders).toHaveLength(5);

    for (const id of [...boulders].reverse()) {
      expectBlocked(world, STONE);
      croupierOf(world.map).removeToken(world.map, id);
      expect(cellTypeAt(world, STONE)).toBe('stone');
    }

    expect(idsAt(world, STONE)).toEqual([]);
    expect(walkTo(world, STONE)).toMatchObject({ ok: true });
    expect(heroCellOf(world)).toEqual(parseCoordinateKey(STONE));
  });

  it('REQ-RT-085 an empty explored mountain stays closed', () => {
    const world = exploredCorridor();

    expect(idsAt(world, MOUNTAIN)).toEqual([]);
    expectBlocked(world, MOUNTAIN);
  });

  it('REQ-RT-085 only the mountain and the water close a cell by themselves', () => {
    expect(CELL_TYPE_IDS.filter((id) => !TERRAIN[id].passable)).toEqual(['mountain', 'water']);
  });
});
