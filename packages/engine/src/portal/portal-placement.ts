import { isTerrainPassable } from '../boards/terrain';
import { HexObjectFactory } from '../factory/hex-object-factory';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type HexMapModel from '../map/models/hex-map-model';
import type { HexTileModel } from '../map/models/hex-tile-model';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { coordinateKey, hexDistance } from '../utils/hex-utils';
import {
  placeNewToken,
  removeToken,
  tokenCellOf,
  tokenIdOn,
  tokenOn,
} from '../world/token-commands';

function tileAt(map: HexMapModel, at: IHexCoordinates): HexTileModel | undefined {
  const key = coordinateKey(at);
  return map.tiles.find((tile) => coordinateKey(tile.coordinates) === key);
}

function isFreeGround(map: HexMapModel, tile: HexTileModel, occupied: Set<string>): boolean {
  return (
    isTerrainPassable(tile.terrain) &&
    tile.terrain === 'ground' &&
    !tile.exit &&
    tokenIdOn(map, tile) === null &&
    !tile.movementBlocked &&
    !occupied.has(coordinateKey(tile.coordinates))
  );
}

export function findPortalSpot(
  map: HexMapModel,
  desired: IHexCoordinates,
  occupied: IHexCoordinates[] = [],
): IHexCoordinates | null {
  const taken = new Set(occupied.map(coordinateKey));
  const free = map.tiles
    .filter((tile) => isFreeGround(map, tile, taken))
    .sort(
      (a, b) =>
        hexDistance(a.coordinates, desired) - hexDistance(b.coordinates, desired) ||
        coordinateKey(a.coordinates).localeCompare(coordinateKey(b.coordinates)),
    );
  return free[0] ? { ...free[0].coordinates } : null;
}

export function placeReturnPortal(map: HexMapModel, spot: IHexCoordinates): string | null {
  const tile = tileAt(map, spot);
  if (!tile) return null;
  const placed = placeNewToken(map, tile, (id) =>
    HexObjectFactory.create(id, HEXOBJECT_KEYS.RETURN_PORTAL),
  );
  return placed.kind === 'PLACED' ? placed.token.id : null;
}

export function removeReturnPortal(map: HexMapModel, tokenId: string): boolean {
  const tile = tokenCellOf(map, tokenId)?.tile;
  if (!tile || tokenOn(map, tile)?.hexobjectKey !== HEXOBJECT_KEYS.RETURN_PORTAL) return false;
  removeToken('CROUPIER', map, tile);
  return true;
}
