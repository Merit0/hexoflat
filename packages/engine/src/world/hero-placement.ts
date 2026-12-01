import type HexMapModel from '../map/models/hex-map-model';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type { ExitSide } from '../boards/exits';
import { freeCellNearExit, freeCellNearObject } from '../boards/board-queries';
import { MapRegistry, type LocationKey } from '../registry/world-map-registry';
import type { RandomNumberGenerator } from '../utils/random';
import { objectActionDestination } from '../map/object-transition';
import { EHexActionType } from '../enums/hex-action-type';

export function findEntryHex(
  map: HexMapModel | null,
  locationKey: LocationKey,
  random: RandomNumberGenerator,
  fromLocation?: LocationKey,
): IHexCoordinates | null {
  if (!map) return null;

  const returnGate = fromLocation
    ? map.tiles.find((tile) => {
        const destination = objectActionDestination(tile.hexobject, EHexActionType.ENTER);
        return destination?.type === 'WORLD' && destination.locationKey === fromLocation;
      })?.hexobject?.hexobjectKey
    : undefined;
  const byReturn = returnGate ? freeCellNearObject(map, returnGate, random) : null;
  if (byReturn) return byReturn;
  const entryKey = MapRegistry.get(locationKey).entryHexobjectKey;
  const byEntry = entryKey ? freeCellNearObject(map, entryKey, random) : null;
  return byEntry ?? freeCellNearExit(map, undefined, random);
}

export function findArrivalHex(
  map: HexMapModel | null,
  arrivalSide: ExitSide | null,
  random: RandomNumberGenerator,
): IHexCoordinates | null {
  return map && arrivalSide ? freeCellNearExit(map, arrivalSide, random) : null;
}
