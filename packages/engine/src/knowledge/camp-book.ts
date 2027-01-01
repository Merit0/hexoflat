import { explorerOf } from '../world/game-boards';
import type HexMapModel from '../map/models/hex-map-model';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { campObjectSpots } from '../content/boards/camp-object-spot';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { coordinateKey, getHexNeighbors } from '../utils/hex-utils';
import { isCampLocation } from '../registry/location-key';
import { behaviorOn } from '../world/token-commands';

function drawnBookHex(): IHexCoordinates {
  const [spot] = campObjectSpots(HEXOBJECT_KEYS.KNOWLEDGE_BOOK);
  if (!spot) throw new Error('the camp drawing has no knowledge-book');
  return { ...spot };
}

export const CAMP_BOOK_HEX: IHexCoordinates = drawnBookHex();

/** The server has no map yet: it knows the camp is a fixed drawing with the Book at this hex. */
export function standsAtCampBook(
  locationKey: string,
  coordinates: IHexCoordinates | null,
): boolean {
  if (!isCampLocation(locationKey) || !coordinates) return false;
  return getHexNeighbors(coordinates).some(
    (hex) => coordinateKey(hex) === coordinateKey(CAMP_BOOK_HEX),
  );
}

export function canReachBook(map: HexMapModel, coordinates: IHexCoordinates | null): boolean {
  if (!coordinates) return false;
  const neighbors = new Set(getHexNeighbors(coordinates).map(coordinateKey));
  return map.cells.some(
    (tile) =>
      explorerOf(map).isExplored(tile.coordinates) &&
      behaviorOn(map, tile)?.hexobjectKey === 'knowledge-book' &&
      neighbors.has(coordinateKey(tile.coordinates)),
  );
}
