import type { StaticBoardDrawing } from '../content/boards/schemas';
import { parseBoardRows, boardRowsAreRectangular } from '../boards/board-rows';
import { inwardNeighbours, seamCoordinates } from '../boards/board-seams';
import {
  GROUND_SYMBOL,
  MOUNTAIN_SYMBOL,
  VOID_SYMBOL,
  WALL_SYMBOL,
  WATER_SYMBOL,
  EXIT_SYMBOL,
} from '../boards/board-symbols';
import { TERRAIN_SYMBOLS } from '../boards/terrain';
import { OPPOSITE_SIDE, type ExitSide } from '../boards/exits';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { coordinateKey } from '../utils/hex-utils';

const STATIC_SYMBOLS = new Set([...TERRAIN_SYMBOLS, WALL_SYMBOL, VOID_SYMBOL, EXIT_SYMBOL]);

const SEAM_SYMBOLS = new Set([
  EXIT_SYMBOL,
  MOUNTAIN_SYMBOL,
  WATER_SYMBOL,
  VOID_SYMBOL,
  WALL_SYMBOL,
]);

interface SeamCell {
  at: IHexCoordinates;
  symbol: string;
}

export function lintStaticDrawing(
  drawing: StaticBoardDrawing,
  boardColumns: number,
  boardRows: number,
): string[] {
  const issues: string[] = [];
  const grid = parseBoardRows(drawing.rows);

  if (!boardRowsAreRectangular(grid)) {
    issues.push(`drawing "${drawing.id}": rows are not rectangular`);
  }
  if (grid.length !== boardRows || grid.some((row) => row.length !== boardColumns)) {
    issues.push(`drawing "${drawing.id}": must be exactly ${boardColumns}x${boardRows}`);
  }

  for (const row of grid) {
    for (const symbol of row) {
      if (STATIC_SYMBOLS.has(symbol)) continue;
      if (!drawing.legend[symbol]) {
        issues.push(`drawing "${drawing.id}": symbol "${symbol}" has no legend entry`);
      }
    }
  }

  return issues;
}

function seamCells(grid: string[][], side: ExitSide): SeamCell[] {
  return seamCoordinates(side).map((at) => ({
    at,
    symbol: grid[at.rowIndex][at.columnIndex],
  }));
}

export function lintSeam(
  here: { id: string; rows: string[] },
  there: { id: string; rows: string[] },
  side: ExitSide,
): string[] {
  const issues: string[] = [];
  const hereGrid = parseBoardRows(here.rows);
  const thereGrid = parseBoardRows(there.rows);
  const ours = seamCells(hereGrid, side);
  const theirs = seamCells(thereGrid, OPPOSITE_SIDE[side]);
  const name = `seam "${here.id}" ${side} / "${there.id}" ${OPPOSITE_SIDE[side]}`;
  ours.forEach((cell, index) => {
    const at = coordinateKey(cell.at);
    if (cell.symbol !== theirs[index].symbol)
      issues.push(`${name}: cell ${at} is "${cell.symbol}" here, "${theirs[index].symbol}" there`);
    if (!SEAM_SYMBOLS.has(cell.symbol))
      issues.push(`${name}: cell ${at} is open ground but no '>' exit`);
  });
  for (const [grid, cells, edge] of [
    [hereGrid, ours, side],
    [thereGrid, theirs, OPPOSITE_SIDE[side]],
  ] as const) {
    for (const cell of cells.filter(({ symbol }) => symbol === EXIT_SYMBOL)) {
      const open = inwardNeighbours(cell.at, edge).some(
        (next) => grid[next.rowIndex]?.[next.columnIndex] === GROUND_SYMBOL,
      );
      if (!open) issues.push(`${name}: exit ${coordinateKey(cell.at)} has no ground behind it`);
    }
  }
  return issues;
}
