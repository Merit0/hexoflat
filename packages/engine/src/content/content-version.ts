/**
 * Bump this whenever a content shape/data change would make an old save
 * incompatible (renamed/removed fields, changed groupType, etc). Saves
 * written under a version that `isReadableContentVersion` refuses are
 * discarded on load rather than risking a mismatch with the current content
 * catalog.
 */
export const CONTENT_VERSION = 3;

export function isReadableContentVersion(version: unknown): boolean {
  return version === CONTENT_VERSION;
}
