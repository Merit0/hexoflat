import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { coordinateKey, getHexNeighbors } from '../utils/hex-utils';
import type { ExitSide } from './exits';
import type { CellTypeId } from './cell-type';

export interface BoardCell {
  readonly coordinates: IHexCoordinates;
  readonly cellType?: CellTypeId;
  readonly mapConnector?: ExitSide;
}

export type CellIndex<T extends BoardCell = BoardCell> = ReadonlyMap<string, T>;

export function cellIndexOf<T extends BoardCell>(board: {
  readonly cells: readonly T[];
}): Map<string, T> {
  return new Map(board.cells.map((cell) => [coordinateKey(cell.coordinates), cell]));
}

export function cellAt<T extends BoardCell>(
  cells: CellIndex<T>,
  at: IHexCoordinates,
): T | undefined {
  return cells.get(coordinateKey(at));
}

export function neighbourCells<T extends BoardCell>(
  cells: CellIndex<T>,
  center: IHexCoordinates,
): T[] {
  return getHexNeighbors(center).flatMap((at) => cellAt(cells, at) ?? []);
}
