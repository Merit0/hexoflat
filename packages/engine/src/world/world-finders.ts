import type { LocationKey, SurfaceLocationKey } from '../registry/location-key';
import type { GameBoards } from './game-boards';
import type { ServerWorld } from './server-world';

export interface WorldFinders {
  loadStored(locationKey: LocationKey): ServerWorld | null;
  loadById(mapId: string): ServerWorld | null;
  create(locationKey: SurfaceLocationKey): ServerWorld;
  game: GameBoards;
}

export function worldsWithTokenChanges(finders: WorldFinders, ...worlds: ServerWorld[]) {
  const byId = new Map(worlds.map((world) => [world.map.id, world]));
  for (const {
    payload: { boardId },
  } of finders.game.tokenEvents.peek()) {
    if (byId.has(boardId)) continue;
    const world = finders.loadById(boardId);
    if (world) byId.set(boardId, world);
  }
  return [...byId.values()];
}
