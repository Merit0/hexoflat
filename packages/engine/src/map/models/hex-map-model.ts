import type { SecretPathNumber } from './hex-tile-model';
import { Complexity } from '../../enums/complexity';
import { HexTileModel } from './hex-tile-model';
import { plainCopy } from '../../utils/plain-copy';
import { HexTileBuilder } from '../builders/hex-tile-builder';
import { IHexMapPlacement } from '../../abstraction/hex-map-placement';
import { IHexCoordinates } from '../interfaces/hex-tile-config-interface';
import { deriveStream } from '../../utils/random-seeded';
import type { RouteName } from '../route-name';
import type { IHexResourceSpawner } from '../../abstraction/hex-resource-spawner';
import type { IPendingTileAction } from '../../abstraction/hex-tile-abstraction';
import { EHexActionType } from '../../enums/hex-action-type';
import { DEFAULT_TERRAIN, type TerrainId } from '../../boards/terrain';
import { drawnTokenId, playTokenId } from '../../boards/token-ids';
import type { ExitSide } from '../../boards/exits';
import { SaveDocumentInvalidError } from '../../world/save-document-error';
export type TFogPolicy = 'FOG' | 'ALL_REVEALED';

export interface TokenIdSource {
  boardId: string;
  next: number;
}

interface IWorldMap {
  name: string;
  width: number;
  height: number;
  complexity: Complexity;
  config: IHexMapPlacement[];
  tiles: HexTileModel[];
}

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
  tokenIds?: TokenIdSource;
}

export interface ISerializedHexMap {
  name: string;
  width: number;
  height: number;
  complexity: Complexity;
  config: IHexMapPlacement[];
  tiles: ISerializedHexTile[];
  fogPolicy?: TFogPolicy;
}

export default class HexMapModel implements IWorldMap {
  private _name = '';
  private _width = 0;
  private _height = 0;
  private _complexity: Complexity = Complexity.NORMAL;
  private _mapTilesConfig: IHexMapPlacement[] = [];
  private _tiles: HexTileModel[] = [];
  private _fogPolicy: TFogPolicy = 'FOG';
  private _tokenIds: TokenIdSource | null = null;

  set name(mapName: string) {
    this._name = mapName;
  }

  get name(): string {
    return this._name;
  }

  set width(mapWidth: number) {
    this._width = mapWidth;
  }

  get width(): number {
    return this._width;
  }

  set height(mapHeight: number) {
    this._height = mapHeight;
  }

  get height(): number {
    return this._height;
  }

  set config(mapTilesConfig: IHexMapPlacement[]) {
    this._mapTilesConfig = mapTilesConfig;
  }

  get config(): IHexMapPlacement[] {
    return this._mapTilesConfig;
  }

  set complexity(mapComplexity: Complexity) {
    this._complexity = mapComplexity;
  }

  get complexity(): Complexity {
    return this._complexity;
  }

  get tiles(): HexTileModel[] {
    return this._tiles;
  }

  set tiles(tiles: HexTileModel[]) {
    this._tiles = tiles;
  }

  public tileAt(at: IHexCoordinates): HexTileModel | undefined {
    return this._tiles.find(
      ({ coordinates }) =>
        coordinates.columnIndex === at.columnIndex && coordinates.rowIndex === at.rowIndex,
    );
  }

  get fogPolicy(): TFogPolicy {
    return this._fogPolicy;
  }

  set fogPolicy(v: TFogPolicy) {
    this._fogPolicy = v === 'ALL_REVEALED' ? 'ALL_REVEALED' : 'FOG';
  }

  get tokenIds(): TokenIdSource | null {
    return this._tokenIds ? { ...this._tokenIds } : null;
  }

  set tokenIds(source: TokenIdSource | null) {
    this._tokenIds = source ? { ...source } : null;
  }

  public mintTokenId(): string {
    const source = this.tokenIdSource();
    const id = playTokenId(source.boardId, source.next);
    source.next += 1;
    return id;
  }

  public regrownTokenId(at: IHexCoordinates): string {
    return drawnTokenId(this.tokenIdSource().boardId, at);
  }

  private tokenIdSource(): TokenIdSource {
    if (!this._tokenIds) throw new Error('TOKEN_ID_SOURCE_MISSING: the board has no id');
    return this._tokenIds;
  }

  public generateTiles(): void {
    this.tiles = [];

    for (let columnIndex = 0; columnIndex < this.width; columnIndex++) {
      for (let rowIndex = 0; rowIndex < this.height; rowIndex++) {
        const hex = new HexTileBuilder().coordinates({ columnIndex, rowIndex }).build();
        this._tiles.push(hex);
      }
    }

    if (!this.config.length) return;

    const tileByCoordinate = new Map<string, HexTileModel>();
    for (const t of this._tiles) {
      tileByCoordinate.set(`${t.coordinates.columnIndex}:${t.coordinates.rowIndex}`, t);
    }

    for (const tileConfig of this.config) {
      for (const c of tileConfig.coordinates) {
        const key = `${c.columnIndex}:${c.rowIndex}`;
        const tile = tileByCoordinate.get(key);

        if (!tile) {
          console.warn(
            `Missing tile with coordinates: [${c.columnIndex},${c.rowIndex}] for place ${tileConfig.hexobject?.hexobjectKey ?? 'unknown'}`,
          );
          continue;
        }

        tile.coordinates = { columnIndex: c.columnIndex, rowIndex: c.rowIndex };

        tile.hexBackgroundImagePath = tileConfig.initialTileImage?.length
          ? tileConfig.initialTileImage[
              Math.floor(
                deriveStream(key, 'tile-background')() * tileConfig.initialTileImage.length,
              )
            ]
          : '';
      }
    }
  }

  public toJSON() {
    return plainCopy({
      name: this.name,
      width: this.width,
      height: this.height,
      complexity: this.complexity,
      config: this.config,
      fogPolicy: this.fogPolicy,
      tiles: this.tiles.map((t) => ({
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

  public static fromJSON(
    raw: ISerializedHexMap,
    now: number,
    options: BoardJsonOptions = {},
  ): HexMapModel {
    const map = new HexMapModel();
    map.tokenIds = options.tokenIds ?? null;
    map.name = raw.name;
    map.width = raw.width;
    map.height = raw.height;
    map.complexity = raw.complexity;
    map.config = raw.config;
    map.fogPolicy = raw.fogPolicy ?? 'FOG';

    map.tiles = raw.tiles.map((t) => {
      const tile = new HexTileModel();
      tile.isRevealed = t.isRevealed ?? false;
      tile.hexBackgroundImagePath = t.imagePath ?? '';
      if (!t.coordinates || 'encounter' in t || 'hexobject' in t || 'hiddenObject' in t)
        throw new SaveDocumentInvalidError('serialized board cell');
      tile.coordinates = t.coordinates;

      tile.movementBlocked = t.movementBlocked ?? false;

      tile.resourceSpawner = t.resourceSpawner ?? null;
      tile.pendingAction = t.pendingAction ?? null;
      tile.terrain = t.terrain ?? DEFAULT_TERRAIN;
      tile.exit = t.exit;
      tile.regionId = t.regionId;
      tile.secretPathNumber = t.secretPathNumber;

      return tile;
    });

    for (const tile of map.tiles) {
      const action = tile.pendingAction;
      if (action?.type === EHexActionType.USE && !options.keepUseActions) {
        tile.pendingAction = null;
      }
    }

    return map;
  }
}
