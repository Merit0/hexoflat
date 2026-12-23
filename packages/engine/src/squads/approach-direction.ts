import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { axialToPixelPointy, offsetToAxial } from '../utils/hex-utils';

export interface Vector {
  x: number;
  y: number;
}

const DEFAULT_APPROACH: Vector = { x: -1, y: 0 };

export function approachDirection(squad: IHexCoordinates, hero: IHexCoordinates): Vector {
  const from = axialToPixelPointy(offsetToAxial(squad), 1);
  const to = axialToPixelPointy(offsetToAxial(hero), 1);
  const x = to.x - from.x;
  const y = to.y - from.y;
  const length = Math.hypot(x, y);
  return length ? { x: x / length, y: y / length } : DEFAULT_APPROACH;
}
