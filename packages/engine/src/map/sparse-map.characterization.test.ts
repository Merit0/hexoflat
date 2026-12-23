import { exploreBoard } from '../world/exploration-test-setup';
import { describe, expect, it } from 'vitest';
import { coordinateKey } from '../utils/hex-utils';
import { cellsInSight } from '../world/hero-sight';
import { NO_GEAR } from '../world/hero-sight-test-setup';
import { findShortestPath } from '../hero-movement/pathfinding-service';
import { cellIndexOf } from '../boards/board-queries';
import { freeCellNear, stepNeighbours } from '../world/cell-entry';
import { testBoard } from '../world/game-boards-test-setup';
import { boardCellsWithTokens } from '../world/token-commands';

const VOID_COORD = { columnIndex: 2, rowIndex: 2 };

function buildSparseMap() {
  const dense = testBoard({ id: 'sparse', width: 5, height: 5 });
  const sparse = testBoard({
    ...dense,
    cells: dense.cells.filter(
      (tile) => coordinateKey(tile.coordinates) !== coordinateKey(VOID_COORD),
    ),
  });
  exploreBoard(sparse);
  return sparse;
}

describe('sparse map characterization', () => {
  it('movement-grid never yields the void coordinate as a neighbour', () => {
    const map = buildSparseMap();
    const index = cellIndexOf(map);

    for (const neighborCoord of [
      { columnIndex: 1, rowIndex: 2 },
      { columnIndex: 3, rowIndex: 2 },
      { columnIndex: 2, rowIndex: 1 },
      { columnIndex: 2, rowIndex: 3 },
    ]) {
      const neighbours = stepNeighbours(index, neighborCoord, boardCellsWithTokens(map));
      expect(
        neighbours.some((n) => coordinateKey(n.coordinates) === coordinateKey(VOID_COORD)),
      ).toBe(false);
    }
  });

  it('findShortestPath routes around a void cell instead of through it', () => {
    const map = buildSparseMap();
    const start = { columnIndex: 0, rowIndex: 2 };
    const target = { columnIndex: 4, rowIndex: 2 };

    const path = findShortestPath(boardCellsWithTokens(map), start, target);

    expect(path).not.toBeNull();
    expect(path?.some((coord) => coordinateKey(coord) === coordinateKey(VOID_COORD))).toBe(false);
  });

  it('the hero sight skips a void neighbour without throwing', () => {
    const map = buildSparseMap();

    const seen = cellsInSight(map, { columnIndex: 1, rowIndex: 2 }, NO_GEAR);

    expect(seen.some((at) => coordinateKey(at) === coordinateKey(VOID_COORD))).toBe(false);
  });

  it('freeCellNear skips a void neighbour without throwing', () => {
    const map = buildSparseMap();
    const near = { columnIndex: 1, rowIndex: 2 };

    const free = freeCellNear(map, near);

    expect(free).not.toBeNull();
    expect(coordinateKey(free as NonNullable<typeof free>)).not.toBe(coordinateKey(VOID_COORD));
  });
});
