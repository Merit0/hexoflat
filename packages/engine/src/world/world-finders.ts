import type { LocationKey, SurfaceLocationKey } from '../registry/location-key';
import type { GameBoards } from './game-boards';
import type { ServerWorld } from './server-world';

export interface WorldFinders {
  loadStored(locationKey: LocationKey): ServerWorld | null;
  loadById(mapId: string): ServerWorld | null;
  create(locationKey: SurfaceLocationKey): ServerWorld;
  game: GameBoards;
}
