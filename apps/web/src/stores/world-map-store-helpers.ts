import { inventorySession } from '@/services/inventory/inventory-session';
import { CAMP_LOCATION } from '@hexoflat/engine/registry/location-key';
import type { LocationKey } from '@hexoflat/engine/registry/world-map-registry';
import type { ClientEngagement } from '@hexoflat/engine/squads/engagement';

export function initialLocationKey(): LocationKey {
  return CAMP_LOCATION;
}

export function myEngagement(
  engagement: ClientEngagement | null | undefined,
): ClientEngagement | null {
  if (!engagement || !engagement.heroIds.includes(inventorySession.heroId)) return null;
  return engagement;
}
