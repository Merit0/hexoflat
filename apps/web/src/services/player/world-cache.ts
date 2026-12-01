import { SURFACE_LOCATION_KEYS } from '@hexoflat/engine/registry/location-key';
import { apiClient } from '@/api/client';
import { inventorySession } from '@/services/inventory/inventory-session';
import { cacheServerWorld } from '@/services/player/world-sync';

export async function reloadWorldDocument(locationKey: string): Promise<void> {
  const headers = { 'X-Player-Session': inventorySession.sessionToken ?? '' };
  const world = await apiClient.post<unknown>('/player/world/ensure', { locationKey }, { headers });
  cacheServerWorld(locationKey, JSON.stringify(world));
}

export async function reloadWorldCache(): Promise<void> {
  const held = inventorySession.presence?.locationKey ?? [];
  for (const locationKey of new Set([...SURFACE_LOCATION_KEYS, held].flat())) {
    await reloadWorldDocument(locationKey);
  }
}
