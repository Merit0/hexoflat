import { afterEach, describe, expect, it, vi } from 'vitest';
import { runOf } from '../chests/chest-test-setup';
import type { LegendEntry } from '../content/boards/schemas';
import { EHexActionType } from '../enums/hex-action-type';
import { besideCell, enter, take, travelRun } from '../token-interaction/back-face-test-setup';
import {
  after,
  applied,
  BESIDE,
  expectRefused,
} from '../token-interaction/harvest-play-test-setup';
import { harvest, servedTo, toolRun } from '../token-interaction/harvest-test-setup';
import { bareHanded, seedShowing } from '../token-interaction/production-harvest-test-setup';
import { arrived, consumedIn, goHome, goInside } from '../token-interaction/secret-cave-test-setup';
import { hexDistance, parseCoordinateKey } from '../utils/hex-utils';
import { outcomeOf } from './back-outcome';
import { projectWorldForClient } from './client-projection';
import {
  FAR_FREE,
  FREE,
  idsAt,
  kindsOn,
  reload,
  silesia,
  slots,
  tokenAt,
  TREE,
} from './drawn-token-test-setup';
import { exploreBoard, exploreCells } from './exploration-test-setup';
import { heroCellOf } from './hero-presence';
import { teleportHero } from './hero-presence-test-setup';
import { drawnAsBefore, redraw } from './redraw-test-setup';
import type { ServerWorld } from './server-world';
import { accessibleTokenOf, boardCellsWithTokens, tokenOnBoard } from './token-commands';
import { walledInExits } from './walled-in-gates';
import { walkWorld } from './world-walk';
import { PLAIN_WALK } from './world-walk-test-setup';

vi.mock('../registry/location-key', async (importOriginal) =>
  (await import('./redrawn-location-test-setup')).withRedrawnSilesia(importOriginal),
);

afterEach(drawnAsBefore);

const { MINE } = EHexActionType;
const FIVE: LegendEntry = { hexobjectKey: 'boulder', instances: 5 };
const SEED_LIMIT = 2000;
const TERRAINS = [
  ['&', 'stone'],
  ['^', 'mountain'],
] as const;

const drawTerrain = (symbol: string, entry?: LegendEntry) =>
  redraw({ [FREE]: symbol }, entry ? { [symbol]: entry } : {});
const cellTypeAt = ({ map }: ServerWorld, cell = FREE) =>
  map.tileAt(parseCoordinateKey(cell))?.cellType;

function walkOnto(world: ServerWorld) {
  exploreBoard(world.map);
  teleportHero(world, parseCoordinateKey(BESIDE));
  return walkWorld(runOf(world), parseCoordinateKey(FREE), PLAIN_WALK);
}

function besideStack(symbol: string): ServerWorld {
  drawTerrain(symbol, FIVE);
  return besideCell(FREE, BESIDE);
}

function besideItems(symbol: string): ServerWorld {
  const world = besideStack(symbol);
  const tokens = idsAt(world, FREE).map((id) => tokenOnBoard(world.map, id)!);
  const worldSeed = Array.from({ length: SEED_LIMIT }, (_, turn) => `items-${turn}`).find((seed) =>
    tokens.every((token) => {
      const outcome = outcomeOf(token, seed);
      return outcome?.type === 'TOKEN' && outcome.hexobjectKey !== 'cave-entrance';
    }),
  );
  if (!worldSeed) throw new Error('no seed gives five items');
  return { ...world, worldSeed };
}

function mineTop(world: ServerWorld) {
  const top = idsAt(world, FREE).at(-1)!;
  const { run, pickaxe } = toolRun(world);
  return { top, mined: after(run, applied(harvest(run, pickaxe, top, MINE))) };
}

function collectTop(world: ServerWorld): void {
  const { top, mined } = mineTop(world);
  applied(take(bareHanded(mined), top));
}

function reloadedBeside(world: ServerWorld): ServerWorld {
  return { ...besideCell(FREE, BESIDE, reload(world)), worldSeed: world.worldSeed };
}

describe.each(TERRAINS)('REQ-RT-090 the drawing lays tokens on %s (%s)', (symbol, terrain) => {
  it('REQ-RT-090 the entry lays five boulders with their own ids on the terrain', () => {
    const world = besideStack(symbol);

    expect(cellTypeAt(world)).toBe(terrain);
    expect(kindsOn(world, FREE)).toEqual(Array(5).fill('boulder'));
    expect(idsAt(world, FREE)).toEqual(slots(0, 1, 2, 3, 4));
    expect(new Set(slots(0, 1, 2, 3, 4).map((id) => tokenOnBoard(world.map, id))).size).toBe(5);
    expect(idsAt(reload(world), FREE)).toEqual(slots(0, 1, 2, 3, 4));
  });

  it('REQ-RT-090 the drawing without the entry has the same terrain and no token', () => {
    const cells = besideStack(symbol).map.cells;
    drawnAsBefore();
    drawTerrain(symbol);
    const world = silesia();

    expect(world.map.cells).toEqual(cells);
    expect(idsAt(world, FREE)).toEqual([]);
  });

  it('REQ-RT-090 the tokens of the letters stay on their cells', () => {
    const before = idsAt(silesia(), TREE);
    const world = besideStack(symbol);

    expect(idsAt(world, TREE)).toEqual(before);
    expect(tokenAt(world, TREE)).toMatchObject({ hexobjectKey: 'tree' });
  });

  it('REQ-RT-091 the stack closes the cell, and an empty cell follows its terrain', () => {
    expect(walkOnto(besideStack(symbol))).toMatchObject({ ok: false, code: 'NO_ROUTE' });
    drawnAsBefore();
    drawTerrain(symbol);
    expect(walkOnto(silesia()).ok).toBe(terrain === 'stone');
  });

  it('REQ-RT-092 MINE works beside the stack and only on its top', () => {
    const world = besideItems(symbol);
    const [below, top] = idsAt(world, FREE).slice(-2);
    const { run, pickaxe } = toolRun(world);

    expectRefused(run, () => harvest(run, pickaxe, below, MINE), 'TOKEN_COVERED');
    teleportHero(world, parseCoordinateKey(FAR_FREE));
    expectRefused(run, () => harvest(run, pickaxe, top, MINE), 'NOT_ADJACENT');
    teleportHero(world, parseCoordinateKey(BESIDE));
    expect(mineTop(world).top).toBe(top);
    expect(tokenOnBoard(world.map, top)?.twoSided).toMatchObject({ activeFace: 'BACK' });
  });

  it('REQ-RT-092 a part of the harvest survives a load', () => {
    const world = besideItems(symbol);
    collectTop(world);
    const { top } = mineTop(world);
    const turned = structuredClone(tokenOnBoard(world.map, top));

    const loaded = reloadedBeside(reload(world));

    expect(idsAt(loaded, FREE)).toEqual(slots(0, 1, 2, 3));
    expect(tokenOnBoard(loaded.map, top)).toEqual(turned);
    expect(accessibleTokenOf(loaded.map, slots(0)[0])?.id).toBe(top);
    expect(cellTypeAt(loaded)).toBe(terrain);
    applied(take(runOf(loaded), top));
    expect(idsAt(loaded, FREE)).toEqual(slots(0, 1, 2));
  });

  it('REQ-RT-092 the whole harvest survives a load and leaves the terrain', () => {
    let world = besideItems(symbol);
    for (let left = 5; left > 0; left -= 1) {
      expect(idsAt(world, FREE)).toHaveLength(left);
      collectTop(world);
      world = reloadedBeside(world);
    }

    expect(idsAt(world, FREE)).toEqual([]);
    expect(cellTypeAt(world)).toBe(terrain);
    const walk = walkOnto(world);
    if (terrain === 'stone') expect(walk).toMatchObject({ ok: true });
    else expect(walk).toMatchObject({ ok: false, code: 'NO_ROUTE' });
    expect(heroCellOf(world)).toEqual(parseCoordinateKey(terrain === 'stone' ? FREE : BESIDE));
  });

  it('REQ-RT-092 ENTER opens a revealed cave, and the return removes only the cave', () => {
    const board = besideStack(symbol);
    const top = idsAt(board, FREE).at(-1)!;
    const world = { ...board, worldSeed: seedShowing(board, top, 'cave-entrance') };
    const { mined } = mineTop(world);
    expect(enter(travelRun(world), slots(0)[0])).toMatchObject({
      ok: false,
      code: 'TOKEN_COVERED',
    });

    const home = arrived(goHome(goInside(world, top, mined.progress).run));

    expect(consumedIn(home)).toHaveLength(1);
    expect(idsAt(world, FREE)).toEqual(slots(0, 1, 2, 3));
    expect(hexDistance(heroCellOf(home.destination)!, parseCoordinateKey(FREE))).toBe(1);
    expect(cellTypeAt(world)).toBe(terrain);
  });

  it('REQ-RT-093 fog hides the terrain and its tokens until the hero explores the cell', () => {
    drawTerrain(symbol, FIVE);
    const world = silesia();
    const { run } = toolRun(world);
    const cellOf = () =>
      projectWorldForClient(world, 'PLAYER').cells.find(
        ({ coordinates }) => hexDistance(coordinates, parseCoordinateKey(FREE)) === 0,
      );

    expect(cellOf()).toEqual({ kind: 'hidden', coordinates: parseCoordinateKey(FREE) });
    expect(slots(0, 1, 2, 3, 4).map((id) => servedTo(run, id))).toEqual(Array(5).fill(undefined));

    exploreCells(world.map, parseCoordinateKey(FREE));

    expect(cellOf()).toMatchObject({ kind: 'revealed', cellType: terrain });
    expect(slots(0, 1, 2, 3, 4).map((id) => servedTo(run, id)?.id)).toEqual(slots(0, 1, 2, 3, 4));
  });
});

describe('REQ-RT-088 the edge of the board under boulders', () => {
  it('REQ-RT-088 each edge mountain holds five boulders and no exit is walled in', () => {
    const world = besideStack('^');
    const edge = world.map.cells.filter(
      ({ cellType, coordinates: { columnIndex, rowIndex } }) =>
        cellType === 'mountain' && ([0, 17].includes(columnIndex) || [0, 16].includes(rowIndex)),
    );

    expect(edge.length).toBeGreaterThan(0);
    for (const { coordinates: at } of edge)
      expect(kindsOn(world, `${at.columnIndex}:${at.rowIndex}`)).toEqual(Array(5).fill('boulder'));
    expect(world.map.cells.filter(({ mapConnector }) => mapConnector).length).toBeGreaterThan(0);
    expect(walledInExits(boardCellsWithTokens(world.map))).toEqual([]);
  });
});
