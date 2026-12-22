import { HexTileModel } from './hex-tile-model';
import { IHexCoordinates } from '../interfaces/hex-tile-config-interface';
import { DEFAULT_CELL_TYPE, type CellTypeId } from '../../boards/cell-type';
import type { ExitSide } from '../../boards/exits';
import type { BoardId } from '../../boards/board-id';
import { assertBoardCells, requireBoardId } from '../../boards/board-structure';

export interface ISerializedHexTile {
  coordinates: IHexCoordinates;
  cellType?: CellTypeId;
  mapConnector?: ExitSide;
}

export interface BoardIdentity {
  readonly id: string;
  readonly mapId: string;
}

export interface ISerializedHexMap extends BoardIdentity {
  readonly cells: ISerializedHexTile[];
}

export interface BoardSpec extends BoardIdentity {
  readonly cells: readonly HexTileModel[];
}

function ownedCell({ coordinates, cellType, mapConnector }: HexTileModel): HexTileModel {
  const cell = new HexTileModel({ coordinates, cellType, mapConnector });
  Object.freeze(cell.coordinates);
  return Object.freeze(cell);
}

export default class HexMapModel {
  readonly id: BoardId;
  readonly mapId: string;
  readonly cells: readonly HexTileModel[];

  constructor(spec: BoardSpec) {
    this.id = requireBoardId(spec.id);
    assertBoardCells(this.id, spec.cells);
    this.mapId = spec.mapId;
    this.cells = Object.freeze(spec.cells.map(ownedCell));
    Object.freeze(this);
  }

  tileAt(at: IHexCoordinates): HexTileModel | undefined {
    return this.cells.find(
      ({ coordinates }) =>
        coordinates.columnIndex === at.columnIndex && coordinates.rowIndex === at.rowIndex,
    );
  }

  toJSON(): ISerializedHexMap {
    return {
      id: this.id,
      mapId: this.mapId,
      cells: this.cells.map(({ coordinates, cellType, mapConnector }) => ({
        coordinates: { columnIndex: coordinates.columnIndex, rowIndex: coordinates.rowIndex },
        ...(cellType === DEFAULT_CELL_TYPE ? {} : { cellType }),
        ...(mapConnector ? { mapConnector } : {}),
      })),
    };
  }

  static fromJSON(
    { cells }: Pick<ISerializedHexMap, 'cells'>,
    { id, mapId }: BoardIdentity,
  ): HexMapModel {
    return new HexMapModel({ id, mapId, cells: cells.map((cell) => new HexTileModel(cell)) });
  }
}
