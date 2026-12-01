import type { DelveProfile } from './delve-profile-schema';
import { SILESIA_DELVES } from './silesia';

export { DelveProfileSchema, MAX_DELVE_WILL, type DelveProfile } from './delve-profile-schema';

export { DELVE_TABLE_RULES } from './delve-rules.content';

export const DELVE_PROFILES: readonly DelveProfile[] = [...SILESIA_DELVES];

export function delveProfileOf(id: string): DelveProfile {
  const profile = DELVE_PROFILES.find((candidate) => candidate.id === id);
  if (!profile) throw new Error(`unknown delve profile "${id}"`);
  return profile;
}
