import { watch } from 'vue';
import { useHeroInventoryStore } from '@/stores/hero-inventory-store';

export function useOpenInventoryOnPickup(onPickup: () => void) {
  const inventory = useHeroInventoryStore();

  watch(
    () => inventory.items.reduce((total, item) => total + item.amount, 0),
    (next, previous) => {
      if (inventory.isHydrated && next > previous) onPickup();
    },
    { flush: 'sync' },
  );
}
