import { HEXOBJECT_KEYS, type THexobjectKey } from '../registry/hexobjects-registry';

export const PORTAL_KINDS: readonly THexobjectKey[] = [
  HEXOBJECT_KEYS.HOMELAND_GATE,
  HEXOBJECT_KEYS.CAMPING_ENTRANCE,
  HEXOBJECT_KEYS.CAVE_ENTRANCE,
  HEXOBJECT_KEYS.HEAVEN_PORTAL,
];

export const RESOURCE_KINDS: readonly THexobjectKey[] = [HEXOBJECT_KEYS.TREE, HEXOBJECT_KEYS.ROCK];

export const DRAWN_TOKEN_KINDS: ReadonlySet<THexobjectKey> = new Set([
  ...PORTAL_KINDS,
  ...RESOURCE_KINDS,
]);

export const ENABLED_TOKEN_KINDS: ReadonlySet<THexobjectKey> = new Set([
  HEXOBJECT_KEYS.HERO,
  HEXOBJECT_KEYS.CAVE_EXIT,
  HEXOBJECT_KEYS.HERO_PORTAL_ENDPOINT,
  ...DRAWN_TOKEN_KINDS,
]);
