import HexMapModel from '@hexoflat/engine/map/models/hex-map-model';
import { CAMP_LOCATION } from '@hexoflat/engine/registry/location-key';
import type { LocationKey } from '@hexoflat/engine/registry/world-map-registry';
import { getWorldSeed } from '@/services/rng/world-rng';
import type { ClientEngagement } from '@hexoflat/engine/squads/engagement';

export function initialLocationKey(): LocationKey {
  return CAMP_LOCATION;
}

export function requireWorldSeed(): string {
  const seed = getWorldSeed();
  if (!seed) throw new Error('world seed is not set before creating a board');
  return seed;
}

export function servedEngagement(
  engagement: ClientEngagement | null | undefined,
  map: HexMapModel | null,
  heroId: string,
): ClientEngagement | null {
  if (!engagement || !map || !engagement.heroIds.includes(heroId)) return null;
  return engagement;
}
