import { computed } from 'vue';
import { getPrototype } from '@hexoflat/engine';
import { contentKey } from '@hexoflat/engine/content/content-keys';
import { HAND_SLOTS } from '@hexoflat/engine/tools/hero-tools';
import {
  equipSlotKey,
  useHeroInventoryStore,
  type InventoryItem,
} from '@/stores/hero-inventory-store';
import { useWorldMapStore } from '@/stores/world-map-store';

export function useHandSlots() {
  const inventory = useHeroInventoryStore();
  const world = useWorldMapStore();

  return computed<InventoryItem[]>(() =>
    HAND_SLOTS.flatMap((slot) => {
      const item = inventory.equippedItems[slot];
      if (item) return [item];
      const hand = world.snapshot?.tools.find((tool) => tool.slot === slot);
      if (!hand) return [];
      const key = contentKey(hand.kind);
      return [
        {
          id: hand.id,
          key,
          type: getPrototype(key).groupType,
          amount: 1,
          slotKey: equipSlotKey(slot),
          isNew: false,
        },
      ];
    }),
  );
}
