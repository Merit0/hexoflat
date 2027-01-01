import { describe, expect, it } from 'vitest';
import { EHexobjectGroup } from '../abstraction/hexobject-abstraction';
import { isCollectible, isItemKey } from './collectible';

describe('REQ-TM-071 the one rule of an inventory item', () => {
  it('REQ-TM-071 the item groups are loot, tools and equipment', () => {
    const groups = Object.values(EHexobjectGroup);

    expect(groups.filter((groupType) => isCollectible({ groupType })).sort()).toEqual([
      EHexobjectGroup.EQUIPMENT,
      EHexobjectGroup.LOOT,
      EHexobjectGroup.TOOL,
    ]);
  });

  it('REQ-TM-071 REQ-TM-087 REQ-TM-089 a shipped key follows the group of its kind', () => {
    const items = ['wooden-log', 'stone', 'diamond', 'hero-portal'];
    const nonItems = ['tree', 'boulder', 'cave-entrance', 'hero-portal-endpoint'];

    expect([...items, ...nonItems].filter(isItemKey)).toEqual(items);
  });

  it.each(['ghost', 'toString', '', undefined, null, 7])(
    'REQ-TM-081 %s is no item and does not throw',
    (raw) => {
      expect(isItemKey(raw)).toBe(false);
    },
  );
});
