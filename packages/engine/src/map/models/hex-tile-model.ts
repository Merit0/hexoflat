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

  constructor(geometry: CellGeometry) {
    this.coordinates = {
      columnIndex: geometry.coordinates.columnIndex,
      rowIndex: geometry.coordinates.rowIndex,
    };
    this.cellType = geometry.cellType ?? DEFAULT_CELL_TYPE;
    this.mapConnector = geometry.mapConnector;
  }
}
