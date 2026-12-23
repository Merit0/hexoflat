import { EHexobjectGroup } from '../abstraction/hexobject-abstraction';
import { getPrototype } from '../content';
import { ENABLED_TOOL_KINDS } from '../tools/hero-tools';

export const ENABLED_TOKEN_KINDS: ReadonlySet<EHexobjectGroup> = new Set([
  EHexobjectGroup.HERO,
  ...ENABLED_TOOL_KINDS.map((kind) => getPrototype(kind).groupType),
]);
