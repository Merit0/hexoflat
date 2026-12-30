import { describe, expect, it } from 'vitest';
import { parseBoardRows } from '../boards/board-rows';
import { getReachableTileDistances } from '../hero-movement/reachable-range-service';
import type { LocationKey } from '../registry/location-key';
import { MapRegistry } from '../registry/world-map-registry';
import { offeredTo, toolRun } from '../token-interaction/harvest-test-setup';
import { coordinateKey, getHexNeighbors, parseCoordinateKey } from '../utils/hex-utils';
import { exploreBoard } from './exploration-test-setup';
import { croupierOf, GameBoards } from './game-boards';
import { productionGame } from './game-boards-test-setup';
import {
  createServerWorld,
  createServerWorldWithoutHero,
  teleportHero,
} from './hero-presence-test-setup';
import { NO_GEAR } from './hero-sight-test-setup';
import type { ServerWorld } from './server-world';
import { tokenCellOf, tokensOnBoard } from './token-commands';
import { withTokensLaidOut } from './token-layout';

const RESOURCES = ['tree', 'boulder'];
const REGION = [
  { board: 'silesia', entry: '8:1', stone: 5, reach: 131, reachAfter: 232, buried: 0 },
  { board: 'silesia-north', entry: '8:15', stone: 3, reach: 131, reachAfter: 232, buried: 7 },
  { board: 'silesia-south', entry: '8:1', stone: 2, reach: 107, reachAfter: 223, buried: 8 },
  { board: 'silesia-west', entry: '16:8', stone: 0, reach: 97, reachAfter: 139, buried: 44 },
  { board: 'silesia-east', entry: '1:8', stone: 2, reach: 151, reachAfter: 243, buried: 2 },
] as const;
const GATE_TREES = ['8:5', '9:4', '10:4', '10:5'];
const CAMP_FACILITIES = {
  G: '7:4',
  P: '10:5',
  Q: '8:6',
  F: '9:8',
  T: '8:9',
  S: '10:9',
  B: '10:10',
};

const rowsOf = (board: LocationKey) => parseBoardRows(MapRegistry.get(board).staticDrawing!.rows);
const cellsWith = (board: LocationKey, symbol: string) =>
  rowsOf(board).flatMap((row, rowIndex) =>
    row.flatMap((drawn, columnIndex) =>
      drawn === symbol ? [coordinateKey({ columnIndex, rowIndex })] : [],
    ),
  );
const kindsAt = ({ map }: ServerWorld, cell: string) =>
  GameBoards.ofBoard(map)
    .tokens.stackAt(map, parseCoordinateKey(cell))
    .map(({ hexobjectKey }) => hexobjectKey);

function opened(board: LocationKey): ServerWorld {
  return withTokensLaidOut(
    createServerWorldWithoutHero(board, board, 'seed', 'hero-1', NO_GEAR, productionGame()),
    'DRAWN',
  );
}

const resourcesOf = ({ map }: ServerWorld) =>
  tokensOnBoard(map)
    .filter(({ hexobjectKey }) => RESOURCES.includes(hexobjectKey))
    .map(({ id }) => ({ id, at: tokenCellOf(map, id)!.coordinates }));

const reachFrom = ({ map }: ServerWorld, entry: string) =>
  getReachableTileDistances(map, parseCoordinateKey(entry), map.cells.length);

function harvestAll(world: ServerWorld, entry: string): void {
  for (let near = resourcesOf(world); near.length;) {
    const reached = reachFrom(world, entry);
    near = resourcesOf(world).filter(({ at }) =>
      getHexNeighbors(at).some((hex) => {
        const isConnector = !!world.map.tileAt(hex)?.mapConnector;
        return !isConnector && reached.has(coordinateKey(hex));
      }),
    );
    for (const { id } of near.reverse()) croupierOf(world.map).removeToken(world.map, id);
  }
}

describe.each(REGION)('REQ-LAND-001 the landscape of $board', (row) => {
  const { board, entry, stone, reach, reachAfter, buried } = row;

  it('REQ-LAND-001 the edge is mountain, except the connectors and the void corners', () => {
    const rows = rowsOf(board);
    const edge = rows.flatMap((symbols, rowIndex) =>
      symbols.filter(
        (_, columnIndex) => [0, 16].includes(rowIndex) || [0, 17].includes(columnIndex),
      ),
    );

    expect(edge).toHaveLength(66);
    expect(edge.filter((symbol) => !['^', '>', '~'].includes(symbol))).toEqual([]);
    expect(cellsWith(board, '^')).toHaveLength(edge.filter((symbol) => symbol === '^').length);
    expect(cellsWith(board, 'K')).toEqual([]);
  });

  it('REQ-LAND-002 each mountain holds five boulders and each stone holds its own count', () => {
    const world = opened(board);

    for (const cell of cellsWith(board, '^'))
      expect(kindsAt(world, cell), cell).toEqual(Array(5).fill('boulder'));
    for (const cell of cellsWith(board, '&'))
      expect(kindsAt(world, cell), cell).toEqual(Array(stone).fill('boulder'));
    const ids = tokensOnBoard(world.map).map(({ id }) => id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('REQ-LAND-003 each exit is free and in reach, and no open cell is cut off', () => {
    const world = opened(board);
    exploreBoard(world.map);
    const reached = reachFrom(world, entry);
    const exits = world.map.cells.filter(({ mapConnector }) => mapConnector);
    const cutOff = world.map.cells
      .filter(({ cellType }) => cellType === 'ground' || cellType === 'stone')
      .map(({ coordinates }) => coordinateKey(coordinates))
      .filter((cell) => !reached.has(cell) && kindsAt(world, cell).length === 0);

    expect(exits.map(({ coordinates }) => coordinateKey(coordinates))).toEqual(
      cellsWith(board, '>'),
    );
    for (const { coordinates } of exits) {
      expect(kindsAt(world, coordinateKey(coordinates))).toEqual([]);
      expect(reached.has(coordinateKey(coordinates))).toBe(true);
    }
    expect(cutOff).toEqual([]);
    expect(reached.size).toBe(reach);
  });

  it('REQ-LAND-004 the harvest opens every inner cell, and only edge stacks stay buried', () => {
    const world = opened(board);
    exploreBoard(world.map);

    harvestAll(world, entry);

    const left = new Set(resourcesOf(world).map(({ at }) => coordinateKey(at)));
    expect(left.size).toBe(buried);
    expect(cellsWith(board, '^')).toEqual(expect.arrayContaining([...left]));
    expect(reachFrom(world, entry).size).toBe(reachAfter);
    for (const cell of cellsWith(board, '^')) expect(reachFrom(world, entry).has(cell)).toBe(false);
  });
});

describe('REQ-LAND-005 the camp is a clearing in the forest', () => {
  const trees = cellsWith('camping', 'A');

  it('REQ-LAND-005 23 trees close the edge and leave the gate and the clearing', () => {
    const world = opened('camping');

    expect(trees).toHaveLength(23);
    for (const cell of trees) expect(kindsAt(world, cell), cell).toEqual(['tree']);
    expect(reachFrom(world, '7:5').size).toBe(36);
    for (const cell of trees) expect(reachFrom(world, '7:5').has(cell)).toBe(false);
  });

  it('REQ-LAND-005 each facility keeps its cell and has an open cell beside it', () => {
    const reached = reachFrom(opened('camping'), '7:5');

    for (const [symbol, cell] of Object.entries(CAMP_FACILITIES)) {
      expect(cellsWith('camping', symbol)).toEqual([cell]);
      const beside = getHexNeighbors(parseCoordinateKey(cell)).map(coordinateKey);
      expect(beside.some((near) => reached.has(near))).toBe(true);
    }
  });

  it('REQ-LAND-005 an axe gets no action on a tree of the camp', () => {
    const world = withTokensLaidOut(
      createServerWorld('camping', 'camping', 'seed', 'hero-1', NO_GEAR, productionGame()),
      'DRAWN',
    );
    teleportHero(world, parseCoordinateKey('7:5'));

    expect(offeredTo(toolRun(world).run, 'camping:8:4')).toEqual([]);
  });
});

describe('REQ-LAND-006 the camp gate of silesia stands in the forest', () => {
  it('REQ-LAND-006 four trees surround the gate and two cells stay open', () => {
    const world = opened('silesia');
    exploreBoard(world.map);
    const reached = reachFrom(world, '8:1');
    const beside = getHexNeighbors(parseCoordinateKey('9:5')).map(coordinateKey);

    expect(kindsAt(world, '9:5')).toEqual(['camping-entrance']);
    expect(kindsAt(world, '10:3')).toEqual(['cave-entrance']);
    for (const cell of GATE_TREES) expect(kindsAt(world, cell), cell).toEqual(['tree']);
    expect(beside.filter((cell) => reached.has(cell)).sort()).toEqual(['10:6', '9:6']);
  });
});
