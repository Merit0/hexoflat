import type { THexobject } from '../abstraction/hexobject-abstraction';
import { isTerrainPassable } from '../boards/terrain';
import { HexObjectFactory } from '../factory/hex-object-factory';
import type { THexobjectKey } from '../registry/hexobjects-registry';
import { coordinateKey } from '../utils/hex-utils';
import { pickRandom, type RandomNumberGenerator } from '../utils/random';
import type { IHexCoordinates } from './interfaces/hex-tile-config-interface';
import type HexMapModel from './models/hex-map-model';
import type { HexTileModel } from './models/hex-tile-model';
import { tokenIdOn } from '../world/token-commands';
import { croupierOf } from '../world/game-boards';

export type ObjectPlacement =
  | { strategy: 'random-empty'; random: RandomNumberGenerator }
  | { strategy: 'empty'; coordinates: IHexCoordinates };

export interface PlacementRestrictions {
  occupied?: readonly IHexCoordinates[];
  eligible?: (tile: HexTileModel) => boolean;
}

export type PlacementResult =
  { ok: true; coordinates: IHexCoordinates } | { ok: false; reason: 'NO_ELIGIBLE_HEX' };

function available(tile: HexTileModel, restrictions: PlacementRestrictions): boolean {
  return (
    isTerrainPassable(tile.terrain) &&
    !tile.movementBlocked &&
    !tile.resourceSpawner &&
    !tile.pendingAction &&
    !tile.exit &&
    !restrictions.occupied?.some((at) => coordinateKey(at) === coordinateKey(tile.coordinates)) &&
    (restrictions.eligible?.(tile) ?? true)
  );
}

export function planObjectPlacement(
  map: HexMapModel,
  placement: ObjectPlacement,
  restrictions: PlacementRestrictions = {},
): PlacementResult {
  if (placement.strategy !== 'random-empty') {
    const tile = map.cells.find(
      (candidate) => coordinateKey(candidate.coordinates) === coordinateKey(placement.coordinates),
    );
    if (!tile || !available(tile, restrictions) || tokenIdOn(map, tile) !== null)
      return { ok: false, reason: 'NO_ELIGIBLE_HEX' };
    return { ok: true, coordinates: { ...tile.coordinates } };
  }
  const candidates = map.cells
    .filter((tile) => tokenIdOn(map, tile) === null && available(tile, restrictions))
    .sort(
      (a, b) =>
        a.coordinates.rowIndex - b.coordinates.rowIndex ||
        a.coordinates.columnIndex - b.coordinates.columnIndex,
    );
  const chosen = pickRandom(candidates, placement.random);
  return chosen
    ? { ok: true, coordinates: { ...chosen.coordinates } }
    : { ok: false, reason: 'NO_ELIGIBLE_HEX' };
}

export function placeMapObject(
  map: HexMapModel,
  objectKey: THexobjectKey,
  placement: ObjectPlacement,
  restrictions: PlacementRestrictions = {},
):
  | (PlacementResult & { ok: false })
  | { ok: false; reason: 'TOKEN_REFUSED' }
  | { ok: true; coordinates: IHexCoordinates; object: THexobject } {
  const result = planObjectPlacement(map, placement, restrictions);
  if (!result.ok) return result;
  const tile = map.cells.find(
    (candidate) => coordinateKey(candidate.coordinates) === coordinateKey(result.coordinates),
  )!;
  const placed = croupierOf(map).placeNewToken(map, tile.coordinates, (id) =>
    HexObjectFactory.create(id, objectKey),
  );
  if (placed.kind === 'REFUSED') return { ok: false, reason: 'TOKEN_REFUSED' };
  return { ...result, object: placed.token };
}
