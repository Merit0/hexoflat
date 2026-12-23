import { EXIT_SYMBOL, VOID_SYMBOL } from '../boards/board-symbols';
import { EXIT_SIDES, type ExitSide } from '../boards/exits';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { coordinateKey } from '../utils/hex-utils';

interface Extents {
  minRow: number;
  maxRow: number;
  minColumn: number;
  maxColumn: number;
}

function shapeExtents(grid: string[][]): Extents | null {
  let extents: Extents | null = null;
  grid.forEach((cells, rowIndex) => {
    cells.forEach((symbol, columnIndex) => {
      if (symbol === VOID_SYMBOL) return;
      extents = extents
        ? {
            minRow: Math.min(extents.minRow, rowIndex),
            maxRow: Math.max(extents.maxRow, rowIndex),
            minColumn: Math.min(extents.minColumn, columnIndex),
            maxColumn: Math.max(extents.maxColumn, columnIndex),
          }
        : { minRow: rowIndex, maxRow: rowIndex, minColumn: columnIndex, maxColumn: columnIndex };
    });
  });
  return extents;
}

export function exitSideCandidates(grid: string[][]): Map<string, ExitSide[]> {
  const sides = new Map<string, ExitSide[]>();
  const extents = shapeExtents(grid);
  if (!extents) return sides;

  grid.forEach((cells, rowIndex) => {
    cells.forEach((symbol, columnIndex) => {
      if (symbol !== EXIT_SYMBOL) return;
      const distances: Record<ExitSide, number> = {
        N: rowIndex - extents.minRow,
        S: extents.maxRow - rowIndex,
        W: columnIndex - extents.minColumn,
        E: extents.maxColumn - columnIndex,
      };
      const nearest = Math.min(...EXIT_SIDES.map((side) => distances[side]));
      sides.set(
        coordinateKey({ columnIndex, rowIndex }),
        EXIT_SIDES.filter((side) => distances[side] === nearest),
      );
    });
  });
  return sides;
}

export function classifyExits(grid: string[][]): Map<string, ExitSide> {
  const sides = new Map<string, ExitSide>();
  for (const [key, candidates] of exitSideCandidates(grid)) sides.set(key, candidates[0]);
  return sides;
}

export function exitSideAt(
  exits: Map<string, ExitSide>,
  coordinates: IHexCoordinates,
): ExitSide | undefined {
  return exits.get(coordinateKey(coordinates));
}
