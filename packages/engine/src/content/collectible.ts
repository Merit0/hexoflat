import { EHexobjectGroup } from '../abstraction/hexobject-abstraction';
import { HEXOBJECT_KEYS, type THexobjectKey } from '../registry/hexobjects-registry';

const ITEM_GROUPS: ReadonlySet<EHexobjectGroup> = new Set([
  EHexobjectGroup.LOOT,
  EHexobjectGroup.TOOL,
  EHexobjectGroup.EQUIPMENT,
]);
const INVENTORY_KEYS: ReadonlySet<THexobjectKey> = new Set(Object.values(HEXOBJECT_KEYS));

interface KindIdentity {
  readonly groupType: EHexobjectGroup;
  readonly hexobjectKey: THexobjectKey;
}

export function isCollectible({ groupType, hexobjectKey }: KindIdentity): boolean {
  return ITEM_GROUPS.has(groupType) && INVENTORY_KEYS.has(hexobjectKey);
}
