import { describe, expect, it } from 'vitest';
import { coordinateKey, getHexNeighbors } from '../utils/hex-utils';
import { cellAt, cellIndexOf, type BoardCell } from '../boards/board-queries';
import {
  canEnter,
  freeCellNear,
  freeCellNearExit,
  HERO_ARRIVAL,
  HERO_STEP,
  terrainPassable,
  type CellsWithOccupancy,
} from './cell-entry';

const AT = { columnIndex: 2, rowIndex: 2 };
const alwaysFirst = () => 0;
const alwaysLast = () => 0.999;
const occupied = { isOccupied: () => true };
const vacant = { isOccupied: () => false };
const explored = { isExplored: () => true };
const hidden = { isExplored: () => false };

function cell(overrides: Partial<BoardCell> = {}): BoardCell {
  return { coordinates: AT, cellType: 'ground', ...overrides };
}

function boardOf(
  occupiedAt: readonly BoardCell['coordinates'][] = [],
  exitAt?: typeof AT,
): CellsWithOccupancy {
  const held = new Set(occupiedAt.map(coordinateKey));
  const cells = Array.from({ length: 25 }, (_, index) => {
    const coordinates = { columnIndex: index % 5, rowIndex: Math.floor(index / 5) };
    const isExit = exitAt && coordinateKey(exitAt) === coordinateKey(coordinates);
    return cell({ coordinates, ...(isExit ? { mapConnector: 'N' as const } : {}) });
  });
  return { cells, isOccupied: ({ coordinates }) => held.has(coordinateKey(coordinates)) };
}

describe('cell entry: each condition', () => {
  it('cellAt: a coordinate is a cell only when the board has it', () => {
    const cells = cellIndexOf(boardOf());
    expect(cellAt(cells, AT)).toMatchObject({ coordinates: AT });
    expect(cellAt(cells, { columnIndex: 99, rowIndex: 99 })).toBeUndefined();
  });

  it('terrainPassable: ground, rubble and ledge pass; water and mountain do not', () => {
    expect(terrainPassable(cell({ cellType: 'ground' }))).toBe(true);
    expect(terrainPassable(cell({ cellType: undefined }))).toBe(true);
    expect(terrainPassable(cell({ cellType: 'rubble' }))).toBe(true);
    expect(terrainPassable(cell({ cellType: 'water' }))).toBe(false);
    expect(terrainPassable(cell({ cellType: 'mountain' }))).toBe(false);
  });

  it('canEnter: an occupied cell blocks, a vacant cell does not', () => {
    expect(canEnter(cell(), HERO_ARRIVAL, occupied)).toBe(false);
    expect(canEnter(cell(), HERO_ARRIVAL, vacant)).toBe(true);
    expect(canEnter(cell(), HERO_ARRIVAL)).toBe(true);
  });

  it('canEnter: the board asks its occupancy about the cell and the actor', () => {
    const asked: unknown[] = [];
    const at = cell();
    canEnter(
      at,
      { sight: 'IGNORED', actor: 'AI' },
      { isOccupied: (...question) => asked.push(question) > 1 },
    );
    expect(asked).toEqual([[at, 'AI']]);
  });

  it('canEnter: no cell is never enterable', () => {
    expect(canEnter(undefined, HERO_STEP, explored)).toBe(false);
    expect(canEnter(null, HERO_ARRIVAL)).toBe(false);
  });

  it('canEnter HERO_STEP: needs an explored cell, passable terrain and no occupant', () => {
    expect(canEnter(cell(), HERO_STEP, explored)).toBe(true);
    expect(canEnter(cell(), HERO_STEP, hidden)).toBe(false);
    expect(canEnter(cell({ cellType: 'water' }), HERO_STEP, explored)).toBe(false);
    expect(canEnter(cell(), HERO_STEP, { ...explored, ...occupied })).toBe(false);
    expect(canEnter(cell(), HERO_STEP, { ...explored, ...vacant })).toBe(true);
  });

  it('canEnter HERO_ARRIVAL: the same conditions without the fog rule', () => {
    expect(canEnter(cell(), HERO_ARRIVAL)).toBe(true);
    expect(canEnter(cell({ cellType: 'mountain' }), HERO_ARRIVAL)).toBe(false);
    expect(canEnter(cell(), HERO_ARRIVAL, occupied)).toBe(false);
  });
});

describe('freeCellNear', () => {
  it('returns a neighbour, never the target cell itself', () => {
    const found = freeCellNear(boardOf(), AT)!;
    expect(coordinateKey(found)).not.toBe(coordinateKey(AT));
    expect(getHexNeighbors(AT).map(coordinateKey)).toContain(coordinateKey(found));
  });

  it('is stable without a generator and honours one when passed', () => {
    const map = boardOf();
    expect(freeCellNear(map, AT)).toEqual(freeCellNear(map, AT));
    expect(freeCellNear(map, AT, alwaysFirst)).not.toEqual(freeCellNear(map, AT, alwaysLast));
  });

  it('skips occupied neighbours whatever the generator draws', () => {
    const [survivor, ...blocked] = getHexNeighbors(AT);
    const board = boardOf(blocked);
    expect(freeCellNear(board, AT, alwaysFirst)).toEqual(survivor);
    expect(freeCellNear(board, AT, alwaysLast)).toEqual(survivor);
  });

  it('returns null when every neighbour is occupied', () => {
    expect(freeCellNear(boardOf(getHexNeighbors(AT)), AT)).toBeNull();
  });

  it('returns null when the target is off the board', () => {
    expect(freeCellNear(boardOf(), { columnIndex: 99, rowIndex: 99 })).toBeNull();
  });

  it('ignores neighbours that fall off the board', () => {
    const map = boardOf();
    const found = freeCellNear(map, { columnIndex: 0, rowIndex: 0 })!;
    expect(map.cells.some((t) => coordinateKey(t.coordinates) === coordinateKey(found))).toBe(true);
  });
});

describe('freeCellNearExit', () => {
  it('stands beside the exit, never on it', () => {
    const found = freeCellNearExit(boardOf([], AT), 'N')!;
    expect(getHexNeighbors(AT).map(coordinateKey)).toContain(coordinateKey(found));
  });

  it('never returns the exit cell when it is walled in', () => {
    const board = boardOf(getHexNeighbors(AT), AT);
    expect(freeCellNearExit(board, 'N')).toBeNull();
    expect(freeCellNearExit(board)).toBeNull();
  });
});
