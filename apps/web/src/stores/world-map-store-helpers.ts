import { inventorySession } from '@/services/inventory/inventory-session';
import { CAMP_LOCATION } from '@hexoflat/engine/registry/location-key';
import type { LocationKey } from '@hexoflat/engine/registry/world-map-registry';

export function initialLocationKey(): LocationKey {
  return CAMP_LOCATION;
}

export function isHeroEngaged(
  engagement: { readonly heroIds: readonly string[] } | null | undefined,
): boolean {
  return engagement?.heroIds.includes(inventorySession.heroId) ?? false;
}
