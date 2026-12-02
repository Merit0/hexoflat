import HexMapModel from '@hexoflat/engine/map/models/hex-map-model';
import { CAMP_LOCATION } from '@hexoflat/engine/registry/location-key';
import type { LocationKey } from '@hexoflat/engine/registry/world-map-registry';
import { getWorldSeed } from '@/services/rng/world-rng';
import type { Engagement } from '@hexoflat/engine/squads/engagement';
import { listedEngagedSquads } from '@hexoflat/engine/squads/squad-state';

export function initialLocationKey(): LocationKey {
  return CAMP_LOCATION;
}

export function requireWorldSeed(): string {
  const seed = getWorldSeed();
  if (!seed) throw new Error('world seed is not set before creating a board');
  return seed;
}

export function servedEngagement(
  engagement: Engagement | null | undefined,
  map: HexMapModel | null,
): Engagement | null {
  if (!engagement || !map || !listedEngagedSquads(engagement)) return null;
  return engagement;
}
