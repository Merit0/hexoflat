import type { DomainEvent } from '../commands/types';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { removeReturnPortal } from '../portal/portal-placement';
import type { LocationKey, SurfaceLocationKey } from '../registry/location-key';
import type { ServerWorld } from './server-world';
import type { GameBoards } from './game-boards';

export interface WorldFinders {
  loadStored(locationKey: LocationKey): ServerWorld | null;
  loadById(mapId: string): ServerWorld | null;
  create(locationKey: SurfaceLocationKey): ServerWorld;
  game?: GameBoards;
}

interface Removal {
  locationKey: LocationKey;
  mapId: string | null;
  hex: IHexCoordinates;
  tokenId: string | null;
}

export function removeClosedPortals(
  events: readonly DomainEvent[],
  known: readonly ServerWorld[],
  finders: Pick<WorldFinders, 'loadStored' | 'loadById'>,
): ServerWorld[] {
  const touched: ServerWorld[] = [];
  for (const event of events) {
    if (event.type !== 'PORTAL_CLOSED') continue;
    for (const entry of (event.payload as { remove: Removal[] }).remove) {
      const target =
        known.find(
          (world) =>
            world.locationKey === entry.locationKey &&
            (entry.mapId === null || entry.mapId === world.mapId),
        ) ??
        touched.find((world) => world.locationKey === entry.locationKey) ??
        (entry.mapId ? finders.loadById(entry.mapId) : finders.loadStored(entry.locationKey));
      if (!entry.tokenId || !target || !removeReturnPortal(target.map, entry.tokenId)) continue;
      if (!known.includes(target) && !touched.includes(target)) touched.push(target);
    }
  }
  return touched;
}
