import { SURFACE_LOCATION_KEYS } from '@hexoflat/engine/registry/location-key';
import { apiClient } from '@/api/client';
import { inventorySession } from '@/services/inventory/inventory-session';
import { rememberServerWorld } from '@/services/player/world-sync';
import { parseBoardSnapshot, type BoardSnapshot } from '@/services/world/board-snapshot';

export async function fetchWorldDocument(locationKey: string): Promise<BoardSnapshot> {
  const headers = { 'X-Player-Session': inventorySession.sessionToken ?? '' };
  const world = await apiClient.post<unknown>('/player/world/ensure', { locationKey }, { headers });
  return parseBoardSnapshot(world);
}

export async function reloadWorldDocument(locationKey: string): Promise<void> {
  rememberServerWorld(await fetchWorldDocument(locationKey));
}

export async function reloadWorldCache(): Promise<void> {
  const held = inventorySession.presence?.locationKey ?? [];
  for (const locationKey of new Set([...SURFACE_LOCATION_KEYS, held].flat())) {
    await reloadWorldDocument(locationKey);
  }
}
