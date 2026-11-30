import { LOCATION_KEYS, type LocationKey } from '../../registry/location-key';
import type { DelveProfile } from './delve-profile-schema';
import { SILESIA_DELVES } from './silesia';

export { DelveProfileSchema, MAX_DELVE_WILL, type DelveProfile } from './delve-profile-schema';

export { DELVE_TABLE_RULES } from './delve-rules.content';

export const DELVE_PROFILES: readonly DelveProfile[] = [...SILESIA_DELVES];

export const DELVE_LOCATION = 'cave' satisfies LocationKey;
export type SurfaceLocationKey = Exclude<LocationKey, typeof DELVE_LOCATION>;
export const SURFACE_LOCATION_KEYS = LOCATION_KEYS.filter(isSurfaceLocation);

export function isSurfaceLocation(locationKey: LocationKey): locationKey is SurfaceLocationKey {
  return locationKey !== DELVE_LOCATION;
}

export function delveProfileOf(id: string): DelveProfile {
  const profile = DELVE_PROFILES.find((candidate) => candidate.id === id);
  if (!profile) throw new Error(`unknown delve profile "${id}"`);
  return profile;
}
