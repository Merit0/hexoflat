import { nextTick } from 'vue';
import { LOCATION_KEYS, type LocationKey } from '@hexoflat/engine/registry/location-key';
import { apiClient } from '@/api/client';
import { inventorySession } from '@/services/inventory/inventory-session';
import {
  applyProgress,
  reloadWorldDocument,
  settleInventorySync,
} from '@/services/inventory/inventory-sync';
import { replaceLocationRoute } from '@/services/world/location-navigator';
import { readCachedWorld } from '@/services/world/served-world';
import { useWorldMapStore } from '@/stores/world-map-store';

type RelocateAnswer = { aggregates: { progress: Parameters<typeof applyProgress>[0] } };

function locationOf(raw: string): LocationKey {
  if (!(LOCATION_KEYS as readonly string[]).includes(raw)) throw new Error('Invalid fixture');
  return raw as LocationKey;
}

export async function relocateHero(raw: string): Promise<void> {
  const locationKey = locationOf(raw);
  await settleInventorySync();
  const answer = await apiClient.post<RelocateAnswer>(
    '/player/dev/relocate-fixture',
    { locationKey },
    { headers: { 'X-Player-Session': inventorySession.sessionToken ?? '' } },
  );
  applyProgress(answer.aggregates.progress);
  await reloadWorldDocument(locationKey);
  await replaceLocationRoute(locationKey);
  await nextTick();
  const world = useWorldMapStore();
  if (world.snapshot !== readCachedWorld(locationKey)) world.goToLocation(locationKey);
}
