import { Complexity } from '../../enums/complexity';
import { HexTileModel } from './hex-tile-model';
import { plainCopy } from '../../utils/plain-copy';
import { IHexCoordinates } from '../interfaces/hex-tile-config-interface';
import { DEFAULT_CELL_TYPE, type CellTypeId } from '../../boards/cell-type';
import type { ExitSide } from '../../boards/exits';
import type { BoardId } from '../../boards/board-id';
import { assertBoardCells, requireBoardId } from '../../boards/board-structure';

export type TFogPolicy = 'FOG' | 'ALL_REVEALED';

export interface ISerializedHexTile {
  coordinates: IHexCoordinates;
  cellType?: CellTypeId;
  mapConnector?: ExitSide;
}

export interface ISerializedHexMap {
  name: string;
  width: number;
  height: number;
  complexity: Complexity;
  background: string;
  tiles: ISerializedHexTile[];
  fogPolicy?: TFogPolicy;
}

export interface BoardIdentity {
  readonly id: string;
  readonly mapId: string;
}

export interface BoardSpec extends BoardIdentity {
  readonly name?: string;
  readonly width: number;
  readonly height: number;
  readonly complexity?: Complexity;
  readonly background?: string;
  readonly fogPolicy?: TFogPolicy;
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
  readonly name: string;
  readonly width: number;
  readonly height: number;
  readonly complexity: Complexity;
  readonly background: string;
  readonly fogPolicy: TFogPolicy;
  readonly cells: readonly HexTileModel[];

  constructor(spec: BoardSpec) {
    this.id = requireBoardId(spec.id);
    assertBoardCells(this.id, spec.cells);
    this.mapId = spec.mapId;
    this.name = spec.name ?? '';
    this.width = spec.width;
    this.height = spec.height;
    this.complexity = spec.complexity ?? Complexity.NORMAL;
    this.background = spec.background ?? '';
    this.fogPolicy = spec.fogPolicy ?? 'FOG';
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
    return plainCopy({
      name: this.name,
      width: this.width,
      height: this.height,
      complexity: this.complexity,
      background: this.background,
      fogPolicy: this.fogPolicy,
      tiles: this.cells.map((t) => ({
        coordinates: t.coordinates,
        ...(t.cellType === DEFAULT_CELL_TYPE ? {} : { cellType: t.cellType }),
        ...(t.mapConnector ? { mapConnector: t.mapConnector } : {}),
      })),
    });
  }

  static fromJSON(raw: ISerializedHexMap, identity: BoardIdentity): HexMapModel {
    return new HexMapModel({
      ...identity,
      name: raw.name,
      width: raw.width,
      height: raw.height,
      complexity: raw.complexity,
      background: raw.background,
      fogPolicy: raw.fogPolicy,
      cells: raw.tiles.map((tile) => new HexTileModel(tile)),
    });
  }
}
