import type { SecretPathNumber } from './hex-tile-model';
import { Complexity } from '../../enums/complexity';
import { HexTileModel } from './hex-tile-model';
import { BoardNotLoadedError, BoardTokenStore } from './board-token-store';
import type { TokenRegistry } from './token-registry';
import { plainCopy } from '../../utils/plain-copy';
import { savedIdOf, savedLock } from './saved-token-fields';
import { HexTileBuilder } from '../builders/hex-tile-builder';
import { IHexMapPlacement } from '../../abstraction/hex-map-placement';
import { IHexCoordinates } from '../interfaces/hex-tile-config-interface';
import { EHexobjectGroup, THexobject } from '../../abstraction/hexobject-abstraction';
import { HexObjectFactory } from '../../factory/hex-object-factory';
import { normalizeHealthValue } from '../../utils/combat/health-format';
import { deriveStream } from '../../utils/random-seeded';
import type { RouteName } from '../route-name';
import type { IHexResourceSpawner } from '../../abstraction/hex-resource-spawner';
import type { IPendingTileAction } from '../../abstraction/hex-tile-abstraction';
import { EHexActionType } from '../../enums/hex-action-type';
import { DEFAULT_TERRAIN, type TerrainId } from '../../boards/terrain';
import { drawnTokenId, playTokenId } from '../../boards/token-ids';
import { placeToken, restoreToken, tokenOn } from '../../world/token-commands';
import type { ExitSide } from '../../boards/exits';
import {
  hexobjectFromLegacyEncounter,
  legacySquadKey,
  squadInstanceOf,
  withSquadInstance,
} from '../../squads/squad-migration';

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
  r?: number;
  q?: number;
  isRevealed?: boolean;
  hexobject?: THexobject | null;
  hiddenObject?: THexobject;
  movementBlocked?: boolean;
  resourceSpawner?: IHexResourceSpawner | null;
  pendingAction?: IPendingTileAction | null;
  terrain?: TerrainId;
  exit?: ExitSide;
  regionId?: string;
  secretPathNumber?: SecretPathNumber;
  encounter?: unknown;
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
  private _tokens: BoardTokenStore;

  constructor(tokens: TokenRegistry) {
    this._tokens = new BoardTokenStore(tokens);
  }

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
    if (!this._tokens.loaded) throw new BoardNotLoadedError();
    const kept = new Set(tiles);
    for (const tile of this._tiles) if (!kept.has(tile)) tile.joinStore(null);
    for (const tile of tiles) tile.joinStore(this._tokens);
    this._tiles = tiles;
  }

  get tokens(): BoardTokenStore {
    return this._tokens;
  }

  public tokenById(id: string): THexobject | null {
    return this._tokens.byId(id);
  }

  public tokenAt(at: IHexCoordinates): THexobject | null {
    const tile = this.tileAt(at);
    return tile ? tokenOn(this, tile) : null;
  }

  public coveredTokenAt(at: IHexCoordinates): THexobject | null {
    const tile = this.tileAt(at);
    return tile ? tokenOn(this, tile, 'COVERED') : null;
  }

  private tileAt(at: IHexCoordinates): HexTileModel | undefined {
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
        hex.joinStore(this._tokens);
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
        hexobject: tokenOn(this, t),
        ...(t.coveredTokenId !== null ? { hiddenObject: tokenOn(this, t, 'COVERED')! } : {}),
        ...(t.coveredTokenId === null && t.movementBlocked ? { movementBlocked: true } : {}),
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
    options: { keepUseActions?: boolean; tokenIds?: TokenIdSource; tokens: TokenRegistry },
  ): HexMapModel {
    const map = new HexMapModel(options.tokens);
    map.tokenIds = options.tokenIds ?? null;
    map.name = raw.name;
    map.width = raw.width;
    map.height = raw.height;
    map.complexity = raw.complexity;
    map.config = raw.config;
    map.fogPolicy = raw.fogPolicy ?? 'FOG';

    map.tiles = raw.tiles.map((t) => {
      const tile = new HexTileModel();
      tile.joinStore(map.tokens);
      tile.isRevealed = t.isRevealed ?? false;
      tile.hexBackgroundImagePath = t.imagePath ?? '';
      tile.coordinates = t.coordinates ?? { rowIndex: t.r ?? 0, columnIndex: t.q ?? 0 };

      const boardId = map._tokenIds?.boardId;
      restoreToken(tile, 'TOP', this.restoreHexobject(t, tile.coordinates, boardId));
      restoreToken(
        tile,
        'COVERED',
        this.restoreHexobject({ hexobject: t.hiddenObject }, tile.coordinates, boardId),
      );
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

      const s = tile.resourceSpawner;
      if (
        tile.tokenId === null &&
        !tile.movementBlocked &&
        s?.enabled &&
        typeof s.nextSpawnAt === 'number' &&
        now >= s.nextSpawnAt
      ) {
        placeToken(
          'CROUPIER',
          map,
          tile,
          HexObjectFactory.create(
            map.regrownTokenId(tile.coordinates),
            s.proto.hexobjectKey,
            s.proto.overrides,
          ),
        );
        s.nextSpawnAt = null;
      }
    }

    return map;
  }

  private static restoreHexobject(
    t: ISerializedHexTile,
    coord: IHexCoordinates,
    boardId: string | undefined,
  ): THexobject | null {
    const boardCellId = () => {
      if (!boardId) throw new Error('TOKEN_ID_SOURCE_MISSING: a legacy squad needs a board id');
      return drawnTokenId(boardId, coord);
    };
    const fromEncounter = hexobjectFromLegacyEncounter(t.encounter, boardCellId);
    if (fromEncounter !== undefined) return fromEncounter;
    if (!t.hexobject) return null;
    const legacySquad = legacySquadKey(t.hexobject.hexobjectKey);
    if (legacySquad) return HexObjectFactory.create(boardCellId(), legacySquad);
    return this.hydrateHexobject(t.hexobject);
  }

  public static hydrateHexobject(saved: THexobject): THexobject {
    const overrides: Record<string, any> = {};

    if (typeof saved.quantity === 'number') overrides.quantity = saved.quantity;
    overrides.container = saved.container;
    overrides.token = saved.token;

    if (saved.groupType === EHexobjectGroup.RESOURCE) {
      if (typeof saved.resource?.regrowMs === 'number')
        overrides.regrowMs = saved.resource.regrowMs;
      if (typeof saved.resource?.amount === 'number') overrides.amount = saved.resource.amount;
      if (typeof saved.resource?.isAvailable === 'boolean')
        overrides.isAvailable = saved.resource.isAvailable;
      if (typeof saved.resource?.regrowAt === 'number' || saved.resource?.regrowAt === null) {
        overrides.regrowAt = saved.resource.regrowAt;
      }
    }

    if (saved.groupType === EHexobjectGroup.TOOL) {
      if (typeof saved.tool?.durability === 'number') overrides.durability = saved.tool.durability;
      if (typeof saved.tool?.durabilityMax === 'number')
        overrides.durabilityMax = saved.tool.durabilityMax;
    }

    if (saved.groupType === EHexobjectGroup.CONSTRUCTION)
      overrides.delveProfileId = saved.construction?.delveProfileId;

    const built = HexObjectFactory.create(savedIdOf(saved), saved.hexobjectKey, overrides);

    switch (saved.groupType) {
      case EHexobjectGroup.CREATURE: {
        if ('creature' in built && 'creature' in saved) {
          built.creature.hp = normalizeHealthValue(saved.creature.hp ?? built.creature.hp);
          built.creature.hpMax = normalizeHealthValue(
            saved.creature.hpMax ?? built.creature.hpMax,
            0.1,
          );
          built.creature.attack = saved.creature.attack ?? built.creature.attack;
          built.creature.faction = saved.creature.faction ?? built.creature.faction;
          built.creature.visionRange = saved.creature.visionRange ?? built.creature.visionRange;
          withSquadInstance(built, squadInstanceOf(saved.creature));
        }
        break;
      }

      case EHexobjectGroup.CONSTRUCTION: {
        if ('construction' in built && 'construction' in saved) {
          built.construction.integrity =
            saved.construction.integrity ?? built.construction.integrity;
          built.construction.isLocked = savedLock(
            built.hexobjectKey,
            built.construction,
            saved.construction,
          );
        }
        break;
      }

      case EHexobjectGroup.EQUIPMENT: {
        if ('equipment' in built && 'equipment' in saved) {
          built.equipment.durability = saved.equipment.durability ?? built.equipment.durability;
          built.equipment.durabilityMax =
            saved.equipment.durabilityMax ?? built.equipment.durabilityMax;
        }
        break;
      }

      case EHexobjectGroup.RESOURCE:
      case EHexobjectGroup.TOOL:
      default:
        break;
    }

    return built;
  }
}
