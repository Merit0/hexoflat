import type { ActionDestination } from '../content/content-schema';
import { EHexActionType } from '../enums/hex-action-type';
import { objectActionDestination } from '../map/object-transition';
import { BoardCatalogueError } from './board-catalogue-error';
import {
  cellIndexOf,
  enterableNeighbours,
  HERO_ARRIVAL,
  type BoardCell,
  type BoardCells,
} from './board-queries';

const GATE_DESTINATIONS: ReadonlySet<ActionDestination['type']> = new Set(['WORLD', 'QUEST']);

export function isGateCell(cell: BoardCell): boolean {
  return Object.values(EHexActionType).some((action) => {
    const type = objectActionDestination(cell.hexobject, action)?.type;
    return !!type && GATE_DESTINATIONS.has(type);
  });
}

export function walledInGates<T extends BoardCell>(board: BoardCells<T>): T[] {
  const cells = cellIndexOf(board);
  return board.tiles.filter(
    (cell) =>
      isGateCell(cell) && enterableNeighbours(cells, cell.coordinates, HERO_ARRIVAL).length === 0,
  );
}

export function assertGatesStandable(board: BoardCells, drawingId: string): void {
  const walled = walledInGates(board);
  if (walled.length === 0) return;
  throw new BoardCatalogueError(
    'GATE_WALLED_IN',
    walled
      .map(
        ({ hexobject, coordinates }) =>
          `static drawing "${drawingId}": gate "${hexobject?.hexobjectKey}" at ${coordinates.columnIndex}:${coordinates.rowIndex} has no cell to stand on beside it`,
      )
      .join('\n'),
  );
}

export function walledInExits<T extends BoardCell>(board: BoardCells<T>): T[] {
  const cells = cellIndexOf(board);
  return board.tiles.filter(
    (cell) =>
      !!cell.exit && enterableNeighbours(cells, cell.coordinates, HERO_ARRIVAL).length === 0,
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
