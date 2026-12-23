import { parseBoardRows } from '../boards/board-rows';
import { EXIT_SYMBOL, VOID_SYMBOL } from '../boards/board-symbols';
import type { ExitSide } from '../boards/exits';
import type { AssembledCell } from '../boards/hex-map-assembly';
import { terrainFromSymbol } from '../boards/terrain';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { BoardCellMap, GROUND_CELL, VOID_CELL } from './board-cell-map';
import { classifyExits, exitSideAt } from './drawn-exits';

export function drawnCellAt(
  grid: string[][],
  at: IHexCoordinates,
  exits?: Map<string, ExitSide>,
): AssembledCell {
  const symbol = grid[at.rowIndex]?.[at.columnIndex];
  if (symbol === undefined || symbol === VOID_SYMBOL) return VOID_CELL;
  if (symbol === EXIT_SYMBOL) {
    const mapConnector = exits && exitSideAt(exits, at);
    return mapConnector ? { exists: true, mapConnector } : GROUND_CELL;
  }
  const cellType = terrainFromSymbol(symbol);
  return cellType ? { exists: true, cellType } : GROUND_CELL;
}

export function createDrawnCells(rows: readonly string[]): BoardCellMap {
  const grid = parseBoardRows(rows);
  const exits = classifyExits(grid);
  const cells = new BoardCellMap();
  grid.forEach((row, rowIndex) => {
    row.forEach((_, columnIndex) => {
      const at = { columnIndex, rowIndex };
      const cell = drawnCellAt(grid, at, exits);
      if (cell.exists) cells.set(at, cell);
    });
  });
  return cells;
}
