import { parseBoardRows } from '../boards/board-rows';
import { BOARD_COLUMNS, BOARD_ROWS } from '../boards/board-size';
import { EXIT_SYMBOL, VOID_SYMBOL } from '../boards/board-symbols';
import { classifyExits, exitSideAt, type ExitSide } from '../boards/exits';
import type { AssembledCell } from '../boards/hex-map-assembly';
import { terrainFromSymbol } from '../boards/terrain';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { BoardCellMap, GROUND_CELL, VOID_CELL } from './board-cell-map';

export function drawnCellAt(
  grid: string[][],
  at: IHexCoordinates,
  exits?: Map<string, ExitSide>,
): AssembledCell {
  const symbol = grid[at.rowIndex]?.[at.columnIndex];
  if (symbol === undefined || symbol === VOID_SYMBOL) return VOID_CELL;
  if (symbol === EXIT_SYMBOL) {
    const exit = exits && exitSideAt(exits, at);
    return exit ? { exists: true, exit } : GROUND_CELL;
  }
  const terrain = terrainFromSymbol(symbol);
  return terrain ? { exists: true, terrain } : GROUND_CELL;
}

export function createDrawnCells(rows: readonly string[]): BoardCellMap {
  const grid = parseBoardRows(rows);
  const exits = classifyExits(grid);
  const cells = new BoardCellMap();
  for (let rowIndex = 0; rowIndex < BOARD_ROWS; rowIndex += 1) {
    for (let columnIndex = 0; columnIndex < BOARD_COLUMNS; columnIndex += 1) {
      const at = { columnIndex, rowIndex };
      const cell = drawnCellAt(grid, at, exits);
      if (cell.exists) cells.set(at, cell);
    }
  }
  return cells;
}
