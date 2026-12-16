import type { ServerWorld } from '@hexoflat/engine';
import type { Presence } from '@hexoflat/engine/aggregates/progress-state';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import { NoArrivalError, requireArrival } from '@hexoflat/engine/world/board-arrival';

type Board = Pick<ServerWorld, 'locationKey' | 'mapId' | 'heroCoordinates'>;

export function publicHeroPlaceOf(board: Board): Presence {
  const at = board.heroCoordinates;
  if (!at) throw new NoArrivalError('PRESENCE', board.locationKey, board.mapId);
  return { locationKey: board.locationKey, mapId: board.mapId, coordinates: { ...at } };
}

export function returnCellOf(board: Board): IHexCoordinates | null {
  return board.heroCoordinates ? { ...board.heroCoordinates } : null;
}

export function standHeroOn(board: Board): void {
  requireArrival(board.heroCoordinates, 'PRESENCE', board);
}
