import type { LocationKey } from '../../registry/location-key';
import type { DelveProfile } from './delve-profile-schema';
import { SILESIA_DELVES } from './silesia';

export { DelveProfileSchema, MAX_DELVE_WILL, type DelveProfile } from './delve-profile-schema';

export { DELVE_TABLE_RULES } from './delve-rules.content';

export const DELVE_PROFILES: readonly DelveProfile[] = [...SILESIA_DELVES];

export const SHARED_CAVE_PROFILES: Partial<Record<LocationKey, string>> = {
  cave: 'silesia-cave-north',
};

export function delveProfileOf(id: string): DelveProfile {
  const profile = DELVE_PROFILES.find((candidate) => candidate.id === id);
  if (!profile) throw new Error(`unknown delve profile "${id}"`);
  return profile;
}

export function delveProfileForBoard(
  locationKey: LocationKey,
  entranceProfileId?: string,
): DelveProfile | null {
  const shared = SHARED_CAVE_PROFILES[locationKey];
  if (!shared) return null;
  return delveProfileOf(entranceProfileId ?? shared);
}
