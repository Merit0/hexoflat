import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { axialToOffset, hexDistance, getHexNeighbors } from '../utils/hex-utils';

export const FIELD_RADIUS = 6;
export const FIELD_CENTER = { q: 12, r: 12 };

export function questExitHex(start: IHexCoordinates): IHexCoordinates {
  const center = axialToOffset(FIELD_CENTER);
  const neighbours = getHexNeighbors(start);
  return (
    neighbours.find((hex) => hexDistance(center, hex) > FIELD_RADIUS) ??
    neighbours[neighbours.length - 1]
  );
}
