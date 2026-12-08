import type HexMapModel from '../map/models/hex-map-model';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type { ExitSide } from '../boards/exits';
import { arrivalCellAt, freeCellNearExit, freeCellNearObject } from '../boards/board-queries';
import { isLocationKey, locationRow } from '../registry/location-key';
import { MapRegistry, type LocationKey } from '../registry/world-map-registry';
import type { RandomNumberGenerator } from '../utils/random';
import { tileTransitionContract, transitionNamedBoard } from '../map/transition-contract-of';
import { tokenOn } from './token-commands';

export function findEntryHex(
  map: HexMapModel | null,
  locationKey: LocationKey,
  random: RandomNumberGenerator,
  fromLocation?: LocationKey,
): IHexCoordinates | null {
  if (!map) return null;

  const returnTile = fromLocation
    ? map.tiles.find((tile) => {
        const contract = tileTransitionContract(map, tile);
        return !!contract && transitionNamedBoard(contract) === fromLocation;
      })
    : undefined;
  const returnGate = returnTile ? tokenOn(map, returnTile)?.hexobjectKey : undefined;
  const byReturn = returnGate ? freeCellNearObject(map, returnGate, random) : null;
  if (byReturn) return byReturn;
  const entryKey = MapRegistry.get(locationKey).entryHexobjectKey;
  const byEntry = entryKey ? freeCellNearObject(map, entryKey, random) : null;
  if (byEntry) return byEntry;
  const marker = isLocationKey(locationKey) ? locationRow(locationKey).drawing?.arrival : undefined;
  const byMarker = marker ? arrivalCellAt(map, marker, random) : null;
  return byMarker ?? freeCellNearExit(map, undefined, random);
}

export function findArrivalHex(
  map: HexMapModel | null,
  arrivalSide: ExitSide | null,
  random: RandomNumberGenerator,
): IHexCoordinates | null {
  return map && arrivalSide ? freeCellNearExit(map, arrivalSide, random) : null;
}
