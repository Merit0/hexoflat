import type { SecretPathNumber } from './hex-tile-model';
import { Complexity } from '../../enums/complexity';
import { HexTileModel } from './hex-tile-model';
import { plainCopy } from '../../utils/plain-copy';
import { IHexCoordinates } from '../interfaces/hex-tile-config-interface';
import type { RouteName } from '../route-name';
import { DEFAULT_TERRAIN, type TerrainId } from '../../boards/terrain';
import type { ExitSide } from '../../boards/exits';
export type TFogPolicy = 'FOG' | 'ALL_REVEALED';

export interface ISerializedHexTile {
  imagePath?: string;
  tileKey?: RouteName | null;
  coordinates?: IHexCoordinates;
  isRevealed?: boolean;
  movementBlocked?: boolean;
  terrain?: TerrainId;
  exit?: ExitSide;
  regionId?: string;
  secretPathNumber?: SecretPathNumber;
}

export interface ISerializedHexMap {
  name: string;
  width: number;
  height: number;
  complexity: Complexity;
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
  readonly fogPolicy?: TFogPolicy;
  readonly cells: readonly HexTileModel[];
}

export default class HexMapModel {
  readonly id: string;
  readonly mapId: string;
  readonly name: string;
  readonly width: number;
  readonly height: number;
  readonly complexity: Complexity;
  readonly fogPolicy: TFogPolicy;
  readonly cells: readonly HexTileModel[];

  constructor(spec: BoardSpec) {
    this.id = spec.id;
    this.mapId = spec.mapId;
    this.name = spec.name ?? '';
    this.width = spec.width;
    this.height = spec.height;
    this.complexity = spec.complexity ?? Complexity.NORMAL;
    this.fogPolicy = spec.fogPolicy ?? 'FOG';
    this.cells = [...spec.cells];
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
      fogPolicy: this.fogPolicy,
      tiles: this.cells.map((t) => ({
        imagePath: t.hexBackgroundImagePath,
        tileKey: t.tileKey,
        coordinates: t.coordinates,
        isRevealed: t.isRevealed,
        ...(t.movementBlocked ? { movementBlocked: true } : {}),
        ...(t.terrain === DEFAULT_TERRAIN ? {} : { terrain: t.terrain }),
        ...(t.exit ? { exit: t.exit } : {}),
        ...(t.regionId ? { regionId: t.regionId } : {}),
        ...(t.secretPathNumber ? { secretPathNumber: t.secretPathNumber } : {}),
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
      fogPolicy: raw.fogPolicy,
      cells: raw.tiles.map(tileFromJSON),
    });
  }
}

function tileFromJSON(saved: ISerializedHexTile): HexTileModel {
  const tile = new HexTileModel(saved);
  tile.isRevealed = saved.isRevealed ?? false;
  tile.hexBackgroundImagePath = saved.imagePath ?? '';
  tile.movementBlocked = saved.movementBlocked ?? false;
  tile.secretPathNumber = saved.secretPathNumber;
  return tile;
}
