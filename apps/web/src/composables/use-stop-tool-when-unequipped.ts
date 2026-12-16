import { watch } from 'vue';
import { HEXOBJECT_KEYS } from '@hexoflat/engine/registry/hexobjects-registry';
import type { THeroToolKey } from '@hexoflat/engine/content/equipment.content';
import { useHeroInventoryStore, type InventoryItem } from '@/stores/hero-inventory-store';
import { useHeroToolStore } from '@/stores/hero-tool-store';

export function heldItemForHint(
  hands: readonly (InventoryItem | null)[],
  activeTool: THeroToolKey,
  activeItemId?: string | null,
): InventoryItem | undefined {
  const selected = hands.find((item) => item?.id === activeItemId);
  if (activeItemId && !selected) return undefined;
  return selected?.key === activeTool
    ? selected
    : hands.find((item): item is InventoryItem => item?.key === activeTool);
}

export function useStopToolWhenUnequipped(onStop: () => void) {
  const inventory = useHeroInventoryStore();
  const heroTool = useHeroToolStore();

  watch(
    () => [inventory.equippedItems.weapon, inventory.equippedItems.shield],
    (hands) => {
      const { activeTool, activeItemId, isDragging } = heroTool;
      if (!isDragging || !activeTool) return;
      if (activeTool === HEXOBJECT_KEYS.HAND && !activeItemId) return;
      if (heldItemForHint(hands, activeTool, activeItemId)) return;
      onStop();
      heroTool.activeTool = HEXOBJECT_KEYS.HAND;
      heroTool.activeItemId = null;
    },
  );
}
