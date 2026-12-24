import { HEXOBJECT_KEYS, type THexobjectKey } from '../registry/hexobjects-registry';
import { ENABLED_TOOL_KINDS } from '../tools/hero-tools';

export const ENABLED_TOKEN_KINDS: ReadonlySet<THexobjectKey> = new Set([
  HEXOBJECT_KEYS.HERO,
  ...ENABLED_TOOL_KINDS,
]);
