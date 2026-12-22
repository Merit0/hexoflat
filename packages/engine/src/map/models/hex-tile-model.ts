import { IHexCoordinates } from '../interfaces/hex-tile-config-interface';
import { RouteName } from '../route-name';
import { DEFAULT_TERRAIN, type TerrainId } from '../../boards/terrain';
import type { ExitSide } from '../../boards/exits';

export interface SecretPathNumber {
  value: number;
  hint: boolean;
}

export interface IHexTile {
  tileId: string;
  hexBackgroundImagePath: string;
  isRevealed: boolean;
  movementBlocked?: boolean;
  readonly coordinates: Readonly<IHexCoordinates>;
  coordinatesToString(): string;
  readonly terrain?: TerrainId;
  readonly exit?: ExitSide;
  readonly regionId?: string;
  secretPathNumber?: SecretPathNumber;
}

export class HexTileModel implements IHexTile {
  secretPathNumber?: SecretPathNumber;
  private _movementBlocked = false;
  private _tileId = '';
  private _tileKey: RouteName | null = null;
  private _isRevealed = false;
  private _hexBackgroundImagePath: string = '';

  readonly coordinates: Readonly<IHexCoordinates>;
  readonly terrain: TerrainId;
  readonly exit: ExitSide | undefined;
  readonly regionId: string | undefined;

  constructor(
    geometry: Partial<Pick<IHexTile, 'coordinates' | 'terrain' | 'exit' | 'regionId'>> = {},
  ) {
    this.coordinates = { ...(geometry.coordinates ?? { columnIndex: 0, rowIndex: 0 }) };
    this.terrain = geometry.terrain ?? DEFAULT_TERRAIN;
    this.exit = geometry.exit;
    this.regionId = geometry.regionId;
  }

  get movementBlocked(): boolean {
    return this._movementBlocked;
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

  get hexBackgroundImagePath(): string {
    return this._hexBackgroundImagePath;
  }

  set hexBackgroundImagePath(imagPath: string) {
    this._hexBackgroundImagePath = imagPath;
  }

  coordinatesToString(): string {
    return `${this.coordinates.columnIndex},${this.coordinates.rowIndex}`;
  }
}
