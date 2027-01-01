import { EHexobjectGroup } from '../abstraction/hexobject-abstraction';
import type { THexobjectKey } from '../registry/hexobjects-registry';
import { isContentKey } from './content-keys';
import { CONTENT } from './content-map';

const ITEM_GROUPS: ReadonlySet<EHexobjectGroup> = new Set([
  EHexobjectGroup.LOOT,
  EHexobjectGroup.TOOL,
  EHexobjectGroup.EQUIPMENT,
]);

export function isCollectible({ groupType }: { readonly groupType: EHexobjectGroup }): boolean {
  return ITEM_GROUPS.has(groupType);
}

export function isItemKey(raw: unknown): raw is THexobjectKey {
  return isContentKey(raw) && isCollectible(CONTENT[raw]);
}
