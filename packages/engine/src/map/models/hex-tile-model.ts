import { IHexCoordinates } from '../interfaces/hex-tile-config-interface';
import { DEFAULT_CELL_TYPE, type CellTypeId } from '../../boards/cell-type';
import type { ExitSide } from '../../boards/exits';

export interface CellGeometry {
  readonly coordinates: Readonly<IHexCoordinates>;
  readonly cellType?: CellTypeId;
  readonly mapConnector?: ExitSide;
}

export class HexTileModel {
  readonly coordinates: Readonly<IHexCoordinates>;
  readonly cellType: CellTypeId;
  readonly mapConnector: ExitSide | undefined;

  constructor({ coordinates, cellType = DEFAULT_CELL_TYPE, mapConnector }: CellGeometry) {
    const { columnIndex, rowIndex } = coordinates;
    this.coordinates = { columnIndex, rowIndex };
    this.cellType = cellType;
    this.mapConnector = mapConnector;
  }
}
