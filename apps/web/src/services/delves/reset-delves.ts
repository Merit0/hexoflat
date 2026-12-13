import { DELVE_LOCATION, isDelveLocation } from '@hexoflat/engine/registry/location-key';
import { ensurePresence, sendWorldCommand } from '@/services/inventory/inventory-sync';
import { forgetServerWorld } from '@/services/player/world-sync';
import { holdsPlace } from '@/services/world/held-map';
import { expectArrival } from '@/services/world/presence-location';
import { routeToLocation } from '@/services/world/location-navigator';
import {
  installTravelledWorlds,
  keepStaleAnswer,
  refetchServedWorld,
  cacheServedDocument,
} from '@/services/world/served-world';
import { useBattleStore } from '@/stores/battle-store';
import { useHeroToolStore } from '@/stores/hero-tool-store';
import { useWorldMapStore } from '@/stores/world-map-store';

export async function resetDelves(): Promise<boolean> {
  const world = useWorldMapStore();
  const { currentLocationKey: locationKey, currentMapId: mapId } = world;
  if (!mapId) return false;

  const finishArrival = expectArrival();
  try {
    if (!(await ensurePresence({ locationKey, mapId }))) return false;
    const result = await sendWorldCommand('DEV_RESET_DELVES', { expectedMapId: mapId });
    if (!result.ok) return false;
    if (!holdsPlace(world, { locationKey, mapId })) {
      keepStaleAnswer(result);
      return true;
    }
    let destination = installTravelledWorlds(result);
    if (result.replayed) {
      forgetServerWorld(DELVE_LOCATION);
      const document = await refetchServedWorld();
      if (!holdsPlace(world, { locationKey, mapId })) return true;
      if (document) cacheServedDocument(document);
      destination = document?.locationKey ?? null;
    }
    if (!destination) return false;

    if (isDelveLocation(locationKey)) {
      useBattleStore().close();
      useHeroToolStore().stopTool();
    }
    world.goToLocation(destination);
    if (destination !== locationKey) await routeToLocation(destination);
    return true;
  } finally {
    finishArrival();
  }
}
