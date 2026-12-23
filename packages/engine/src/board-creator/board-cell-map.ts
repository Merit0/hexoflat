import { coordinateKey } from '../utils/hex-utils';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type { AssembledCell } from '../boards/hex-map-assembly';

export class BoardCellMap {
  private readonly cells = new Map<string, AssembledCell>();

  set(coord: IHexCoordinates, cell: AssembledCell): void {
    this.cells.set(coordinateKey(coord), cell);
  }

  get(coord: IHexCoordinates): AssembledCell | undefined {
    return this.cells.get(coordinateKey(coord));
  }

  delete(coord: IHexCoordinates): void {
    this.cells.delete(coordinateKey(coord));
  }

  has(coord: IHexCoordinates): boolean {
    return this.cells.has(coordinateKey(coord));
  }

  entries(): IterableIterator<[string, AssembledCell]> {
    return this.cells.entries();
  }
}

export const VOID_CELL: AssembledCell = { exists: false };
export const GROUND_CELL: AssembledCell = { exists: true };
