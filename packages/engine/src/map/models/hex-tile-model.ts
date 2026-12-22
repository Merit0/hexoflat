import { IHexCoordinates } from '../interfaces/hex-tile-config-interface';
import { DEFAULT_TERRAIN, type TerrainId } from '../../boards/terrain';
import type { ExitSide } from '../../boards/exits';

export interface CellGeometry {
  readonly coordinates: Readonly<IHexCoordinates>;
  readonly cellType?: TerrainId;
  readonly mapConnector?: ExitSide;
}

export class HexTileModel {
  readonly coordinates: Readonly<IHexCoordinates>;
  readonly cellType: TerrainId;
  readonly mapConnector: ExitSide | undefined;

  constructor(geometry: CellGeometry) {
    this.coordinates = {
      columnIndex: geometry.coordinates.columnIndex,
      rowIndex: geometry.coordinates.rowIndex,
    };
    this.cellType = geometry.cellType ?? DEFAULT_TERRAIN;
    this.mapConnector = geometry.mapConnector;
  }
}
