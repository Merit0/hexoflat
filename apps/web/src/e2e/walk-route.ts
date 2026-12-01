import { findShortestPath } from '@hexoflat/engine/hero-movement/pathfinding-service';
import type { TileLike } from '@hexoflat/engine/hero-movement/movement-grid';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import { asSquad } from '@hexoflat/engine/squads/squad-state';

export interface WalkRouteOptions {
  throughSquads?: boolean;
}

export function walkRoute(
  map: { tiles: readonly TileLike[] },
  from: IHexCoordinates,
  to: IHexCoordinates,
  options: WalkRouteOptions = {},
): IHexCoordinates[] | null {
  const tiles = map.tiles.map((tile) => ({
    coordinates: tile.coordinates,
    terrain: tile.terrain,
    movementBlocked: tile.movementBlocked,
    isRevealed: true,
    hexobject: options.throughSquads && asSquad(tile.hexobject) ? null : tile.hexobject,
  }));
  return findShortestPath({ tiles }, from, to)?.slice(1) ?? null;
}
