import { IHexCoordinates } from '../interfaces/hex-tile-config-interface';
import { RouteName } from '../route-name';
import { THexobject } from '../../abstraction/hexobject-abstraction';
import { IHexResourceSpawner } from '../../abstraction/hex-resource-spawner';
import { IPendingTileAction } from '../../abstraction/hex-tile-abstraction';
import { DEFAULT_TERRAIN, type TerrainId } from '../../boards/terrain';
import type { ExitSide } from '../../boards/exits';
import { BoardTokenStore } from './board-token-store';

export interface SecretPathNumber {
  value: number;
  hint: boolean;
}

export interface IHexTile {
  tileId: string;
  hexBackgroundImagePath: string;
  isRevealed: boolean;
  movementBlocked?: boolean;
  coordinates: IHexCoordinates;
  coordinatesToString(): string;
  hexobject: THexobject | null;
  resourceSpawner: IHexResourceSpawner | null;
  pendingAction: IPendingTileAction | null;
  terrain?: TerrainId;
  exit?: ExitSide;
  regionId?: string;
  secretPathNumber?: SecretPathNumber;
}

export class HexTileModel implements IHexTile {
  secretPathNumber?: SecretPathNumber;
  declare private _tokens: BoardTokenStore;
  private _tokenId: string | null = null;
  private _coveredTokenId: string | null = null;
  private _movementBlocked = false;
  private _tileId = '';
  private _tileKey: RouteName | null = null;
  private _isRevealed = false;
  private _hexBackgroundImagePath: string = '';
  private _coordinates: IHexCoordinates = { columnIndex: 0, rowIndex: 0 };
  private _resourceSpawner: IHexResourceSpawner | null = null;
  private _pendingAction: IPendingTileAction | null = null;
  private _terrain: TerrainId = DEFAULT_TERRAIN;
  private _exit: ExitSide | undefined = undefined;
  private _regionId: string | undefined = undefined;

  constructor() {
    Object.defineProperty(this, '_tokens', {
      value: new BoardTokenStore(),
      writable: true,
      enumerable: false,
    });
  }

  get tokenId(): string | null {
    return this._tokenId;
  }

  get coveredTokenId(): string | null {
    return this._coveredTokenId;
  }

  get hexobject(): THexobject | null {
    return this._tokenId === null ? null : this._tokens.get(this._tokenId, 'TOP');
  }

  set hexobject(hexobject: THexobject | null) {
    this._tokenId = this._tokens.swap('TOP', this._tokenId, hexobject);
  }

  get hiddenObject(): THexobject | null {
    return this._coveredTokenId === null ? null : this._tokens.get(this._coveredTokenId, 'COVERED');
  }

  set hiddenObject(hiddenObject: THexobject | null) {
    this._coveredTokenId = this._tokens.swap('COVERED', this._coveredTokenId, hiddenObject);
  }

  joinStore(store: BoardTokenStore): void {
    if (store === this._tokens) return;
    const top = this.hexobject;
    const covered = this.hiddenObject;
    this.hexobject = null;
    this.hiddenObject = null;
    this._tokens = store;
    this.hexobject = top;
    this.hiddenObject = covered;
  }

  get movementBlocked(): boolean {
    return this._movementBlocked || this.hiddenObject !== null;
  }

  set movementBlocked(blocked: boolean) {
    this._movementBlocked = blocked;
  }

  get tileId(): string {
    return this._tileId;
  }

  set tileId(tileId: string) {
    this._tileId = tileId;
  }

  get isRevealed(): boolean {
    return this._isRevealed;
  }

  set isRevealed(isRevealedStatus: boolean) {
    this._isRevealed = isRevealedStatus;
  }

  get tileKey(): RouteName | null {
    return this._tileKey;
  }

  get coordinates(): IHexCoordinates {
    return this._coordinates;
  }

  set coordinates(coordinates: IHexCoordinates) {
    this._coordinates = coordinates;
  }

  get hexBackgroundImagePath(): string {
    return this._hexBackgroundImagePath;
  }

  set hexBackgroundImagePath(imagPath: string) {
    this._hexBackgroundImagePath = imagPath;
  }

  get resourceSpawner(): IHexResourceSpawner | null {
    return this._resourceSpawner;
  }

  set resourceSpawner(resourceSpawner: IHexResourceSpawner | null) {
    this._resourceSpawner = resourceSpawner;
  }

  get pendingAction(): IPendingTileAction | null {
    return this._pendingAction;
  }

  set pendingAction(pendingAction: IPendingTileAction | null) {
    this._pendingAction = pendingAction;
  }

  get terrain(): TerrainId {
    return this._terrain;
  }

  set terrain(terrain: TerrainId) {
    this._terrain = terrain;
  }

  get exit(): ExitSide | undefined {
    return this._exit;
  }

  set exit(exit: ExitSide | undefined) {
    this._exit = exit;
  }

  get regionId(): string | undefined {
    return this._regionId;
  }

  set regionId(regionId: string | undefined) {
    this._regionId = regionId;
  }

  coordinatesToString(): string {
    return `${this.coordinates.columnIndex},${this.coordinates.rowIndex}`;
  }
}
