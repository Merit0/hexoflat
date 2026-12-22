import type { ActionDestination } from '../content/content-schema';
import { EHexActionType } from '../enums/hex-action-type';
import { objectActionDestination } from '../map/object-transition';
import { BoardCatalogueError } from './board-catalogue-error';
import {
  boardToken,
  cellIndexOf,
  enterableNeighbours,
  HERO_ARRIVAL,
  type BoardCell,
  type BoardCells,
} from './board-queries';

const GATE_DESTINATIONS: ReadonlySet<ActionDestination['type']> = new Set(['WORLD', 'QUEST']);

export function isGateCell(cell: BoardCell, board?: BoardCells): boolean {
  return Object.values(EHexActionType).some((action) => {
    const type = objectActionDestination(boardToken(cell, board), action)?.type;
    return !!type && GATE_DESTINATIONS.has(type);
  });
}

export function walledInGates<T extends BoardCell>(board: BoardCells<T>): T[] {
  const cells = cellIndexOf(board);
  return board.cells.filter(
    (cell) =>
      isGateCell(cell, board) &&
      enterableNeighbours(cells, cell.coordinates, HERO_ARRIVAL, board).length === 0,
  );
}

export function assertGatesStandable(board: BoardCells, drawingId: string): void {
  const walled = walledInGates(board);
  if (walled.length === 0) return;
  throw new BoardCatalogueError(
    'GATE_WALLED_IN',
    walled
      .map(
        (cell) =>
          `static drawing "${drawingId}": gate "${boardToken(cell, board)?.hexobjectKey}" at ${cell.coordinates.columnIndex}:${cell.coordinates.rowIndex} has no cell to stand on beside it`,
      )
      .join('\n'),
  );
}

export function walledInExits<T extends BoardCell>(board: BoardCells<T>): T[] {
  const cells = cellIndexOf(board);
  return board.cells.filter(
    (cell) =>
      !!cell.exit && enterableNeighbours(cells, cell.coordinates, HERO_ARRIVAL, board).length === 0,
  );
}

export function assertExitsStandable(board: BoardCells, drawingId: string): void {
  const walled = walledInExits(board);
  if (walled.length === 0) return;
  throw new BoardCatalogueError(
    'EXIT_WALLED_IN',
    walled
      .map(
        ({ exit, coordinates }) =>
          `static drawing "${drawingId}": exit ${exit} at ${coordinates.columnIndex}:${coordinates.rowIndex} has no cell to stand on beside it`,
      )
      .join('\n'),
  );
}
