import type { DomainEvent } from '../commands/types';
import type { SurfaceLocationKey } from '../content/delves';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { removeReturnPortal } from '../portal/portal-placement';
import type { LocationKey } from '../registry/location-key';
import type { ServerWorld } from './server-world';

export interface WorldFinders {
  loadStored(locationKey: LocationKey): ServerWorld | null;
  loadById(mapId: string): ServerWorld | null;
  create(locationKey: SurfaceLocationKey): ServerWorld;
}

interface Removal {
  locationKey: LocationKey;
  mapId: string | null;
  hex: IHexCoordinates;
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
      if (!target || !removeReturnPortal(target.map, entry.hex)) continue;
      if (!known.includes(target) && !touched.includes(target)) touched.push(target);
    }
  }
  return touched;
}
