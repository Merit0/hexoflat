import { HEXOBJECT_KEYS, type THexobjectKey } from '../registry/hexobjects-registry';

export const PORTAL_KINDS: readonly THexobjectKey[] = [
  HEXOBJECT_KEYS.HOMELAND_GATE,
  HEXOBJECT_KEYS.CAMPING_ENTRANCE,
];

export const ENABLED_TOKEN_KINDS: ReadonlySet<THexobjectKey> = new Set([
  HEXOBJECT_KEYS.HERO,
  ...PORTAL_KINDS,
]);
