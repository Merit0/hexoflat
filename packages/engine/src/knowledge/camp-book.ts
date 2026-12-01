import type HexMapModel from '../map/models/hex-map-model';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { getPrototype } from '../content/content-accessors';
import { coordinateKey, getHexNeighbors } from '../utils/hex-utils';
import { isCampLocation } from '../registry/location-key';

export const CAMP_BOOK_HEX: IHexCoordinates = { columnIndex: 10, rowIndex: 10 };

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

/** Additive facility migration: never rebuild the Camp or replace an occupied tile. */
export function installCampBook(map: HexMapModel, hero: IHexCoordinates | null) {
  if (map.tiles.some((t) => t.hexobject?.hexobjectKey === 'knowledge-book')) return;
  const preferred = map.tiles.find(
    (t) => !t.hexobject && t.coordinates.columnIndex === 10 && t.coordinates.rowIndex === 10,
  );
  const tile =
    preferred ??
    map.tiles.find(
      (t) => !t.hexobject && (!hero || coordinateKey(t.coordinates) !== coordinateKey(hero)),
    );
  if (!tile || (hero && coordinateKey(tile.coordinates) === coordinateKey(hero))) return;
  tile.hexobject = { ...getPrototype('knowledge-book'), id: 'camp-knowledge-book' };
  tile.isRevealed = true;
  return tile.coordinates;
}

export function canReachBook(map: HexMapModel, coordinates: IHexCoordinates | null): boolean {
  if (!coordinates) return false;
  const neighbors = new Set(getHexNeighbors(coordinates).map(coordinateKey));
  return map.tiles.some(
    (tile) =>
      tile.isRevealed &&
      tile.hexobject?.hexobjectKey === 'knowledge-book' &&
      neighbors.has(coordinateKey(tile.coordinates)),
  );
}
