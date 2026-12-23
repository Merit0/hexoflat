import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { coordinateKey } from '../utils/hex-utils';

export function drawnTokenId(boardId: string, at: IHexCoordinates): string {
  return `${boardId}:${coordinateKey(at)}`;
}

export function hoverId(at: IHexCoordinates): string {
  return drawnTokenId('hover', at);
}
