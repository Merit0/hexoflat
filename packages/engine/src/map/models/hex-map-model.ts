import type { SecretPathNumber } from './hex-tile-model';
import { Complexity } from '../../enums/complexity';
import { HexTileModel } from './hex-tile-model';
import { plainCopy } from '../../utils/plain-copy';
import { IHexMapPlacement } from '../../abstraction/hex-map-placement';
import { IHexCoordinates } from '../interfaces/hex-tile-config-interface';
import type { RouteName } from '../route-name';
import type { IHexResourceSpawner } from '../../abstraction/hex-resource-spawner';
import type { IPendingTileAction } from '../../abstraction/hex-tile-abstraction';
import { EHexActionType } from '../../enums/hex-action-type';
import { DEFAULT_TERRAIN, type TerrainId } from '../../boards/terrain';
import type { ExitSide } from '../../boards/exits';
import { SaveDocumentInvalidError } from '../../world/save-document-error';
export type TFogPolicy = 'FOG' | 'ALL_REVEALED';

export interface ISerializedHexTile {
  imagePath?: string;
  tileKey?: RouteName | null;
  coordinates?: IHexCoordinates;
  isRevealed?: boolean;
  movementBlocked?: boolean;
  resourceSpawner?: IHexResourceSpawner | null;
  pendingAction?: IPendingTileAction | null;
  terrain?: TerrainId;
  exit?: ExitSide;
  regionId?: string;
  secretPathNumber?: SecretPathNumber;
}

export interface BoardJsonOptions {
  keepUseActions?: boolean;
}

export interface ISerializedHexMap {
  name: string;
  width: number;
  height: number;
  complexity: Complexity;
  config: readonly IHexMapPlacement[];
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
  readonly config?: readonly IHexMapPlacement[];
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
  readonly config: readonly IHexMapPlacement[];
  readonly fogPolicy: TFogPolicy;
  readonly cells: readonly HexTileModel[];

  constructor(spec: BoardSpec) {
    this.id = spec.id;
    this.mapId = spec.mapId;
    this.name = spec.name ?? '';
    this.width = spec.width;
    this.height = spec.height;
    this.complexity = spec.complexity ?? Complexity.NORMAL;
    this.config = [...(spec.config ?? [])];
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
      config: this.config,
      fogPolicy: this.fogPolicy,
      tiles: this.cells.map((t) => ({
        imagePath: t.hexBackgroundImagePath,
        tileKey: t.tileKey,
        coordinates: t.coordinates,
        isRevealed: t.isRevealed,
        ...(t.movementBlocked ? { movementBlocked: true } : {}),
        resourceSpawner: t.resourceSpawner,
        pendingAction: t.pendingAction,
        ...(t.terrain === DEFAULT_TERRAIN ? {} : { terrain: t.terrain }),
        ...(t.exit ? { exit: t.exit } : {}),
        ...(t.regionId ? { regionId: t.regionId } : {}),
        ...(t.secretPathNumber ? { secretPathNumber: t.secretPathNumber } : {}),
      })),
    });
  }

  static fromJSON(
    raw: ISerializedHexMap,
    identity: BoardIdentity,
    options: BoardJsonOptions = {},
  ): HexMapModel {
    return new HexMapModel({
      ...identity,
      name: raw.name,
      width: raw.width,
      height: raw.height,
      complexity: raw.complexity,
      config: raw.config,
      fogPolicy: raw.fogPolicy,
      cells: raw.tiles.map((saved) => tileFromJSON(saved, options)),
    });
  }
}

function tileFromJSON(saved: ISerializedHexTile, options: BoardJsonOptions): HexTileModel {
  if ('encounter' in saved || 'hexobject' in saved || 'hiddenObject' in saved || !saved.coordinates)
    throw new SaveDocumentInvalidError('serialized board cell');
  const tile = new HexTileModel(saved);
  const dropped = saved.pendingAction?.type === EHexActionType.USE && !options.keepUseActions;
  tile.isRevealed = saved.isRevealed ?? false;
  tile.hexBackgroundImagePath = saved.imagePath ?? '';
  tile.movementBlocked = saved.movementBlocked ?? false;
  tile.resourceSpawner = saved.resourceSpawner ?? null;
  tile.pendingAction = dropped ? null : (saved.pendingAction ?? null);
  tile.secretPathNumber = saved.secretPathNumber;
  return tile;
}
