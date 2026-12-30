import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseBoardRows } from '../boards/board-rows';
import { SILESIA_BOARD } from '../content/boards/static/silesia';
import { EHexActionType } from '../enums/hex-action-type';
import { getReachableTileDistances } from '../hero-movement/reachable-range-service';
import {
  besideCell,
  enter,
  HAND,
  take,
  travelRun,
} from '../token-interaction/back-face-test-setup';
import { applied, expectRefused, willOf } from '../token-interaction/harvest-play-test-setup';
import { harvest, offeredTo, servedTo, toolRun } from '../token-interaction/harvest-test-setup';
import { bareHanded, seedShowing } from '../token-interaction/production-harvest-test-setup';
import { arrived, consumedIn, goHome, goInside } from '../token-interaction/secret-cave-test-setup';
import {
  coordinateKey,
  getHexNeighbors,
  hexDistance,
  parseCoordinateKey,
} from '../utils/hex-utils';
import {
  besideAgain,
  collectTop,
  mineTop,
  walkOnto,
  withItemsOnly,
} from './boulder-stack-test-setup';
import { projectWorldSnapshot } from './client-projection';
import {
  BOULDER,
  CAVE,
  FAR_FREE,
  HERO,
  idsAt,
  kindsOn,
  opened,
  PORTAL,
  reload,
  remove,
  silesia,
  tokenAt,
  TREE,
} from './drawn-token-test-setup';
import { exploreBoard, exploreCells, exploredKeysOf } from './exploration-test-setup';
import { croupierOf } from './game-boards';
import { heroCellOf } from './hero-presence';
import { teleportHero } from './hero-presence-test-setup';
import { drawnAsBefore, redraw } from './redraw-test-setup';
import { storedBoardOf } from './saved-board-test-setup';
import type { ServerWorld } from './server-world';
import { tokenCellOf, tokenOnBoard, tokensOnBoard } from './token-commands';

vi.mock('../registry/location-key', async (importOriginal) =>
  (await import('./redrawn-location-test-setup')).withRedrawnSilesia(importOriginal),
);

afterEach(drawnAsBefore);

const { MINE } = EHexActionType;
const STACK = Array<string>(5).fill('boulder');
const SINGLE_BOULDERS = ['10:2', '12:4', '12:8'];
const STONES =
  '11:1 12:1 13:1 14:1 15:1 16:1 14:2 15:2 16:2 15:3 16:3 16:4 16:5 16:13 16:14 14:15 15:15 16:15'.split(
    ' ',
  );
const ROWS_BEFORE_THE_STACKS = [
  '~ = = = ^ ^ ^ ^ > ^ ^ ^ ^ ^ ^ ^ ^ ~',
  ' = = = = K K K . . K K ^ ^ ^ ^ ^ ^ ^',
  '= = = . . K . . . . R K K = ^ ^ ^ ^',
  ' = = = . . . . . . . V . K = = ^ ^ ^',
  '= = . . . . . . . . . . R K K K ^ ^',
  ' = = = . . A . . . C . . . . A K ^ ^',
  '= = = = . A A . . . . . . A A K K ^',
  ' > . . . . . A . . . . . . . A A . >',
  '> . . . . . . . . . . . R . . . . >',
  ' > . . . . A A A . . A A A . . A . >',
  '= . . . A A A A . A A K A A . A K ^',
  ' = = = . A A A A . . A K K A . A K ^',
  '= = = . . A A . . . A A A . . A K ^',
  ' = = = = . A A . . . . A A A . A ^ ^',
  '= = = = . . A A . A . A A A A A ^ ^',
  ' = = = = = . . . . A A A A A ^ ^ ^ ^',
  '~ = = = = = ^ ^ > ^ ^ ^ ^ ^ ^ ^ ^ ~',
];
const SPOTS = [
  { terrain: 'stone', cell: '16:4', beside: '15:4' },
  { terrain: 'mountain', cell: '7:0', beside: '7:1' },
] as const;

const cellsOf = ({ map }: ServerWorld, terrain: string) =>
  map.cells
    .filter(({ cellType }) => cellType === terrain)
    .map(({ coordinates }) => coordinateKey(coordinates));
const stackCells = (world: ServerWorld) => [
  ...cellsOf(world, 'stone'),
  ...cellsOf(world, 'mountain'),
];
const terrainAt = ({ map }: ServerWorld, cell: string) =>
  map.tileAt(parseCoordinateKey(cell))?.cellType;
const ofKind = ({ map }: ServerWorld, kind: string) =>
  tokensOnBoard(map).filter(({ hexobjectKey }) => hexobjectKey === kind);

function drawBeforeTheStacks(): void {
  redraw(Object.fromEntries(STONES.map((cell) => [cell, '^'])), { '&': null, '^': null });
}

function resourcesInReach({ map }: ServerWorld): string[] {
  const reached = getReachableTileDistances(map, heroCellOf({ map })!, map.cells.length);
  const standing = (at: { columnIndex: number; rowIndex: number }) =>
    reached.has(coordinateKey(at)) && !map.tileAt(at)?.mapConnector;
  const cells = [
    ...ofKind({ map } as ServerWorld, 'tree'),
    ...ofKind({ map } as ServerWorld, 'boulder'),
  ].map(({ id }) => tokenCellOf(map, id)!.coordinates);
  return [...new Set(cells.filter((at) => getHexNeighbors(at).some(standing)).map(coordinateKey))];
}

describe('REQ-RT-094 the shipped silesia lays five boulders on each mountain and stone', () => {
  it('REQ-RT-094 only the inner mountains became stone, and each other symbol stays', () => {
    const now = parseBoardRows(SILESIA_BOARD.rows);
    const changed = parseBoardRows(ROWS_BEFORE_THE_STACKS).flatMap((symbols, rowIndex) =>
      symbols.flatMap((symbol, columnIndex) =>
        symbol === now[rowIndex][columnIndex]
          ? []
          : [`${columnIndex}:${rowIndex} ${symbol}${now[rowIndex][columnIndex]}`],
      ),
    );

    expect(changed).toEqual(STONES.map((cell) => `${cell} ^&`));
  });

  it('REQ-RT-094 the 34 mountains lie on the edge and the 18 stones lie inside', () => {
    const world = silesia();
    const isEdge = (cell: string) => {
      const { columnIndex, rowIndex } = parseCoordinateKey(cell);
      return [0, 17].includes(columnIndex) || [0, 16].includes(rowIndex);
    };

    expect(cellsOf(world, 'stone')).toEqual(STONES);
    expect(cellsOf(world, 'stone').some(isEdge)).toBe(false);
    expect(cellsOf(world, 'mountain')).toHaveLength(34);
    expect(cellsOf(world, 'mountain').every(isEdge)).toBe(true);
  });

  it('REQ-RT-094 the board holds 263 boulders and 57 trees, each with its own id', () => {
    const world = silesia();
    const [boulders, trees] = ['boulder', 'tree'].map((kind) => ofKind(world, kind));

    for (const cell of stackCells(world)) expect(kindsOn(world, cell), cell).toEqual(STACK);
    for (const cell of SINGLE_BOULDERS) expect(kindsOn(world, cell), cell).toEqual(['boulder']);
    expect(boulders).toHaveLength(263);
    expect(trees).toHaveLength(57);
    expect(new Set([...boulders, ...trees].map(({ id }) => id)).size).toBe(320);
    expect(ofKind(world, 'mountain')).toEqual([]);
  });

  it('REQ-RT-094 a load gives the same tokens with the same ids', () => {
    const world = silesia();
    const idsOf = ({ map }: ServerWorld) => tokensOnBoard(map).map(({ id }) => id);

    expect(idsOf(reload(world)).sort()).toEqual(idsOf(world).sort());
  });

  it('REQ-RT-094 fog hides a stack until the hero explores its cell', () => {
    const world = silesia();
    const servedStacks = () => [
      ...new Set(
        projectWorldSnapshot(world, 'PLAYER', [])
          .tokens.filter(({ kind }) => kind === 'boulder')
          .map(({ coordinates }) => coordinateKey(coordinates)),
      ),
    ];
    const exploredStacks = () =>
      stackCells(world).filter((cell) => exploredKeysOf(world.map).has(cell));

    expect(exploredStacks()).not.toContain('16:4');
    expect(servedStacks().sort()).toEqual(exploredStacks().sort());

    exploreCells(world.map, parseCoordinateKey('16:4'));

    expect(servedStacks()).toContain('16:4');
    expect(servedStacks().sort()).toEqual(exploredStacks().sort());
  });
});

describe('REQ-RT-095 the hero can harvest every stack of silesia', () => {
  it('REQ-RT-095 20 stacks are in reach at once and the harvest opens the other 32', () => {
    const world = silesia();
    exploreBoard(world.map);
    const stacks = new Set(stackCells(world));
    const waves: number[] = [];

    for (let near = resourcesInReach(world); near.length; near = resourcesInReach(world)) {
      waves.push(near.filter((cell) => stacks.has(cell)).length);
      for (const id of near.flatMap((cell) => idsAt(world, cell).reverse()))
        croupierOf(world.map).removeToken(world.map, id);
    }

    expect(waves).toEqual([20, 15, 13, 4]);
    expect(ofKind(world, 'boulder')).toEqual([]);
  });
});

describe.each(SPOTS)('REQ-RT-096 the shipped stack on $terrain at $cell', (spot) => {
  const { terrain, cell, beside } = spot;
  const besideItems = () => withItemsOnly(besideCell(cell, beside), cell);

  it('REQ-RT-096 only the top boulder can be mined, for 2 Will', () => {
    const world = besideItems();
    const [top, ...covered] = idsAt(world, cell).reverse();
    const { run, pickaxe } = toolRun(world);

    expect(offeredTo(run, top)).toEqual([[pickaxe, MINE]]);
    for (const id of covered) {
      expect(offeredTo(run, id)).toEqual([]);
      expectRefused(run, () => harvest(run, pickaxe, id, MINE), 'TOKEN_COVERED');
    }
    expect(willOf(mineTop(world, cell).mined)).toBe(willOf(run) - 2);
  });

  it('REQ-RT-096 TAKE removes the turned boulder, and a part of the harvest survives a load', () => {
    const world = besideItems();
    const ids = idsAt(world, cell);
    const { top, mined } = mineTop(world, cell);
    expect(offeredTo(bareHanded(mined), top)).toContainEqual([HAND, 'TAKE']);
    applied(take(bareHanded(mined), top));
    const next = mineTop(world, cell).top;
    const turned = structuredClone(tokenOnBoard(world.map, next));

    const loaded = besideAgain(reload(world), world, spot);

    expect(idsAt(loaded, cell)).toEqual(ids.slice(0, 4));
    expect(tokenOnBoard(loaded.map, next)).toEqual(turned);
    expect(servedTo(toolRun(loaded).run, next)).toMatchObject({ face: 'BACK' });
  });

  it('REQ-RT-096 the whole harvest survives loads, and the empty cell follows its terrain', () => {
    let world = besideItems();
    for (let left = 5; left > 0; left -= 1) {
      expect(idsAt(world, cell)).toHaveLength(left);
      expect(walkOnto(world, spot)).toMatchObject({ ok: false, code: 'NO_ROUTE' });
      collectTop(world, cell);
      expect(terrainAt(world, cell)).toBe(terrain);
      world = besideAgain(reload(world), world, spot);
    }

    expect(idsAt(world, cell)).toEqual([]);
    expect(terrainAt(world, cell)).toBe(terrain);
    expect(walkOnto(world, spot).ok).toBe(terrain === 'stone');
    expect(heroCellOf(world)).toEqual(parseCoordinateKey(terrain === 'stone' ? cell : beside));
  });

  it('REQ-RT-096 a return from a secret cave removes only its own boulder', () => {
    const board = besideCell(cell, beside);
    const ids = idsAt(board, cell);
    const world = { ...board, worldSeed: seedShowing(board, ids.at(-1)!, 'cave-entrance') };
    const { top, mined } = mineTop(world, cell);
    expect(enter(travelRun(world), ids[0])).toMatchObject({ ok: false, code: 'TOKEN_COVERED' });

    const home = arrived(goHome(goInside(world, top, mined.progress).run));

    expect(consumedIn(home)).toMatchObject([{ payload: { tokenId: top } }]);
    expect(idsAt(world, cell)).toEqual(ids.slice(0, 4));
    expect(hexDistance(heroCellOf(home.destination)!, parseCoordinateKey(cell))).toBe(1);
    expect(idsAt(reload(world), cell)).toEqual(ids.slice(0, 4));
  });
});

describe('REQ-RT-097 a silesia that was saved before the stacks', () => {
  it('REQ-RT-097 the save keeps its progress and gets the full stacks', () => {
    drawBeforeTheStacks();
    const old = silesia();
    expect(ofKind(old, 'boulder')).toHaveLength(3);
    exploreCells(old.map, ...['16:4', '7:0', TREE, BOULDER].map(parseCoordinateKey));
    teleportHero(old, parseCoordinateKey(FAR_FREE));
    remove(old, TREE);
    remove(old, BOULDER);
    const saved = storedBoardOf(old);
    const explored = exploredKeysOf(old.map);
    drawnAsBefore();
    const warnings: string[] = [];

    const world = opened(saved, { warnings });

    expect(warnings).toEqual([]);
    expect(heroCellOf(world)).toEqual(parseCoordinateKey(FAR_FREE));
    expect(tokenOnBoard(world.map, HERO)).not.toBeNull();
    expect(exploredKeysOf(world.map)).toEqual(explored);
    expect([tokenAt(world, TREE), tokenAt(world, BOULDER)]).toEqual([null, null]);
    expect(kindsOn(world, CAVE)).toEqual(['cave-entrance']);
    expect(kindsOn(world, PORTAL)).toEqual(['camping-entrance']);
    for (const cell of stackCells(world)) expect(kindsOn(world, cell), cell).toEqual(STACK);
    expect(cellsOf(world, 'stone')).toEqual(STONES);
  });
});
