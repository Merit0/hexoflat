import { BoardCatalogueError } from '../boards/board-catalogue-error';
import {
  cellIndexOf,
  arrivalNeighbours,
  type BoardCell,
  type BoardCells,
} from '../boards/board-queries';
import { coordinateKey } from '../utils/hex-utils';

export function walledInExits<T extends BoardCell>(board: BoardCells<T>): T[] {
  const cells = cellIndexOf(board);
  return board.cells.filter(
    (cell) => !!cell.mapConnector && arrivalNeighbours(cells, cell.coordinates, board).length === 0,
  );
}

export function assertExitsStandable(board: BoardCells, drawingId: string): void {
  const walled = walledInExits(board);
  if (walled.length === 0) return;
  throw new BoardCatalogueError(
    'EXIT_WALLED_IN',
    walled
      .map(
        ({ mapConnector, coordinates }) =>
          `static drawing "${drawingId}": exit ${mapConnector} at ${coordinateKey(coordinates)} has no cell to stand on beside it`,
      )
      .join('\n'),
  );
}
