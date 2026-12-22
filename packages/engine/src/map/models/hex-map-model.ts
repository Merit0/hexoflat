import { HexTileModel, type CellGeometry } from './hex-tile-model';
import { IHexCoordinates } from '../interfaces/hex-tile-config-interface';
import { DEFAULT_CELL_TYPE, type CellTypeId } from '../../boards/cell-type';
import type { ExitSide } from '../../boards/exits';
import type { BoardId } from '../../boards/board-id';
import {
  assertBoardCells,
  BoardInvalidError,
  requireBoardId,
  requireMapId,
} from '../../boards/board-structure';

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
  readonly cells: readonly CellGeometry[];
}

function copiedCell(boardId: BoardId, source: CellGeometry | null | undefined): HexTileModel {
  const { coordinates, cellType, mapConnector }: Partial<CellGeometry> = source ?? {};
  if (!coordinates)
    throw new BoardInvalidError(
      'CELL_COORDINATES_INVALID',
      boardId,
      'has a cell without coordinates',
    );
  return new HexTileModel({ coordinates, cellType, mapConnector });
}

function copiedCells(boardId: BoardId, source: readonly CellGeometry[]): HexTileModel[] {
  if (!Array.isArray(source))
    throw new BoardInvalidError('BOARD_CELLS_INVALID', boardId, 'has no list of cells');
  return Array.from(source, (cell: CellGeometry) => copiedCell(boardId, cell));
}

function inReadingOrder(first: HexTileModel, second: HexTileModel): number {
  return (
    first.coordinates.rowIndex - second.coordinates.rowIndex ||
    first.coordinates.columnIndex - second.coordinates.columnIndex
  );
}

function frozenCell(cell: HexTileModel): HexTileModel {
  Object.freeze(cell.coordinates);
  return Object.freeze(cell);
}

export default class HexMapModel {
  readonly id: BoardId;
  readonly mapId: string;
  readonly cells: readonly HexTileModel[];

  constructor(spec: BoardSpec) {
    this.id = requireBoardId(spec.id);
    this.mapId = requireMapId(this.id, spec.mapId);
    const cells = copiedCells(this.id, spec.cells);
    assertBoardCells(this.id, cells);
    this.cells = Object.freeze(cells.sort(inReadingOrder).map(frozenCell));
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
    return new HexMapModel({ id, mapId, cells });
  }
}
