import type { THexobject } from '../abstraction/hexobject-abstraction';
import { isTerrainPassable } from '../boards/terrain';
import { HexObjectFactory } from '../factory/hex-object-factory';
import type { THexobjectKey } from '../registry/hexobjects-registry';
import { coordinateKey } from '../utils/hex-utils';
import { pickRandom, type RandomNumberGenerator } from '../utils/random';
import type { IHexCoordinates } from './interfaces/hex-tile-config-interface';
import type HexMapModel from './models/hex-map-model';
import type { HexTileModel } from './models/hex-tile-model';
import { placeToken, removeToken, tokenIdOn } from '../world/token-commands';
import { tokenOn } from '../world/token-commands';

export type ObjectPlacement =
  | { strategy: 'random-empty'; random: RandomNumberGenerator }
  | { strategy: 'empty'; coordinates: IHexCoordinates }
  | { strategy: 'replace'; coordinates: IHexCoordinates; expectedObjectKey: THexobjectKey };

export interface PlacementRestrictions {
  occupied?: readonly IHexCoordinates[];
  eligible?: (tile: HexTileModel) => boolean;
}

export type PlacementResult =
  | { ok: true; coordinates: IHexCoordinates }
  | { ok: false; reason: 'NO_ELIGIBLE_HEX' | 'REPLACEMENT_MISMATCH' };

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
    const tile = map.tiles.find(
      (candidate) => coordinateKey(candidate.coordinates) === coordinateKey(placement.coordinates),
    );
    if (!tile || !available(tile, restrictions)) return { ok: false, reason: 'NO_ELIGIBLE_HEX' };
    if (placement.strategy === 'replace') {
      if (tokenOn(map, tile)?.hexobjectKey !== placement.expectedObjectKey)
        return { ok: false, reason: 'REPLACEMENT_MISMATCH' };
    } else if (tokenIdOn(map, tile) !== null) return { ok: false, reason: 'NO_ELIGIBLE_HEX' };
    return { ok: true, coordinates: { ...tile.coordinates } };
  }
  const candidates = map.tiles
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
  | { ok: true; coordinates: IHexCoordinates; object: THexobject } {
  const result = planObjectPlacement(map, placement, restrictions);
  if (!result.ok) return result;
  const tile = map.tiles.find(
    (candidate) => coordinateKey(candidate.coordinates) === coordinateKey(result.coordinates),
  )!;
  const object = HexObjectFactory.create(map.mintTokenId(), objectKey);
  if (placement.strategy === 'replace') removeToken('CROUPIER', map, tile);
  placeToken('CROUPIER', map, tile, object);
  return { ...result, object };
}
