import type { DelveProfile } from './delve-profile-schema';
import { SILESIA_DELVES } from './silesia';

export { DelveProfileSchema, MAX_DELVE_WILL, type DelveProfile } from './delve-profile-schema';

export { DELVE_TABLE_RULES } from './delve-rules.content';

export const DELVE_PROFILES: readonly DelveProfile[] = [...SILESIA_DELVES];

export class UnknownDelveProfileError extends Error {
  override readonly name = 'UnknownDelveProfileError';
  readonly code = 'UNKNOWN_DELVE_PROFILE';

  constructor(readonly profileId: string | undefined) {
    super(`unknown delve profile "${profileId}"`);
  }
}

export function knownDelveProfile(id: string | undefined): DelveProfile | null {
  return DELVE_PROFILES.find((candidate) => candidate.id === id) ?? null;
}

export function delveProfileOf(id: string | undefined): DelveProfile {
  const profile = knownDelveProfile(id);
  if (!profile) throw new UnknownDelveProfileError(id);
  return profile;
}
