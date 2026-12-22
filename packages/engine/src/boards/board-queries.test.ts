import { describe, expect, it } from 'vitest';
import { coordinateKey, getHexNeighbors } from '../utils/hex-utils';
import {
  canEnter,
  cellBlocked,
  cellIndexOf,
  freeCellNear,
  freeCellNearExit,
  HERO_ARRIVAL,
  HERO_STEP,
  isCell,
  seenByHero,
  terrainPassable,
  type BoardCell,
  type BoardCells,
} from './board-queries';

const AT = { columnIndex: 2, rowIndex: 2 };
const alwaysFirst = () => 0;
const alwaysLast = () => 0.999;
const occupied = { isOccupied: () => true };
const vacant = { isOccupied: () => false };

function cell(overrides: Partial<BoardCell> = {}): BoardCell {
  return { coordinates: AT, isRevealed: true, terrain: 'ground', ...overrides };
}

function boardOf(
  occupiedAt: readonly BoardCell['coordinates'][] = [],
  exitAt?: typeof AT,
): BoardCells {
  const held = new Set(occupiedAt.map(coordinateKey));
  const cells = Array.from({ length: 25 }, (_, index) => {
    const coordinates = { columnIndex: index % 5, rowIndex: Math.floor(index / 5) };
    const isExit = exitAt && coordinateKey(exitAt) === coordinateKey(coordinates);
    return cell({ coordinates, ...(isExit ? { exit: 'N' as const } : {}) });
  });
  return { cells, isOccupied: ({ coordinates }) => held.has(coordinateKey(coordinates)) };
}

describe('board queries: each condition', () => {
  it('isCell: a coordinate is a cell only when the board has it', () => {
    const cells = cellIndexOf(boardOf());
    expect(isCell(cells, AT)).toBe(true);
    expect(isCell(cells, { columnIndex: 99, rowIndex: 99 })).toBe(false);
  });

  it('terrainPassable: ground, rubble and ledge pass; water and mountain do not', () => {
    expect(terrainPassable(cell({ terrain: 'ground' }))).toBe(true);
    expect(terrainPassable(cell({ terrain: undefined }))).toBe(true);
    expect(terrainPassable(cell({ terrain: 'rubble' }))).toBe(true);
    expect(terrainPassable(cell({ terrain: 'water' }))).toBe(false);
    expect(terrainPassable(cell({ terrain: 'mountain' }))).toBe(false);
  });

  it('cellBlocked: an occupied cell or a movement block blocks, a vacant cell does not', () => {
    expect(cellBlocked(cell(), 'PLAYER', occupied)).toBe(true);
    expect(cellBlocked(cell({ movementBlocked: true }), 'PLAYER', vacant)).toBe(true);
    expect(cellBlocked(cell(), 'PLAYER', vacant)).toBe(false);
    expect(cellBlocked(cell())).toBe(false);
  });

  it('cellBlocked: the board asks its occupancy about the cell and the actor', () => {
    const asked: unknown[] = [];
    const at = cell();
    cellBlocked(at, 'AI', { isOccupied: (...question) => asked.push(question) > 1 });
    expect(asked).toEqual([[at, 'AI']]);
  });

  it('seenByHero: only a revealed cell is seen', () => {
    expect(seenByHero(cell())).toBe(true);
    expect(seenByHero(cell({ isRevealed: false }))).toBe(false);
  });

  it('canEnter: no cell is never enterable', () => {
    expect(canEnter(undefined, HERO_STEP)).toBe(false);
    expect(canEnter(null, HERO_ARRIVAL)).toBe(false);
  });

  it('canEnter HERO_STEP: needs a seen cell, passable terrain and no occupant', () => {
    expect(canEnter(cell(), HERO_STEP)).toBe(true);
    expect(canEnter(cell({ isRevealed: false }), HERO_STEP)).toBe(false);
    expect(canEnter(cell({ terrain: 'water' }), HERO_STEP)).toBe(false);
    expect(canEnter(cell(), HERO_STEP, occupied)).toBe(false);
    expect(canEnter(cell({ movementBlocked: true }), HERO_STEP)).toBe(false);
    expect(canEnter(cell(), HERO_STEP, vacant)).toBe(true);
  });

  it('canEnter HERO_ARRIVAL: the same conditions without the fog rule', () => {
    expect(canEnter(cell({ isRevealed: false }), HERO_ARRIVAL)).toBe(true);
    expect(canEnter(cell({ terrain: 'mountain' }), HERO_ARRIVAL)).toBe(false);
    expect(canEnter(cell(), HERO_ARRIVAL, occupied)).toBe(false);
    expect(canEnter(cell({ movementBlocked: true }), HERO_ARRIVAL)).toBe(false);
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
