import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { cellKeySchema } from '../boards/cell-key';
import { coordinateKey } from '../utils/hex-utils';

export function drawnTokenId(boardId: string, at: IHexCoordinates): string {
  return `${boardId}:${coordinateKey(at)}`;
}

export function isDrawnTokenIdOf(boardId: string, id: string): boolean {
  const prefix = `${boardId}:`;
  return id.startsWith(prefix) && cellKeySchema.safeParse(id.slice(prefix.length)).success;
}

export function hoverId(at: IHexCoordinates): string {
  return drawnTokenId('hover', at);
}
