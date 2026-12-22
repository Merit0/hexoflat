import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import { coordinateKey } from '@hexoflat/engine/utils/hex-utils';
import { onBeforeUnmount, onMounted, watch } from 'vue';
import { knowledgePanelMode } from '@/composables/use-knowledge-panel';
import { closeShopBoard } from '@/composables/use-shop-board';
import { shopDrag } from '@/composables/shop-drag-state';
import { useHeroStashStore } from '@/stores/hero-stash-store';
import { useHeroStore } from '@/stores/hero-store';
import { useTraderStore } from '@/stores/trader-store';
import { useWorldMapStore } from '@/stores/world-map-store';

function heroSpot(coordinates: IHexCoordinates | null): string {
  return coordinates ? coordinateKey(coordinates) : 'none';
}

export function useShopSession() {
  const trader = useTraderStore();
  const hero = useHeroStore();
  const world = useWorldMapStore();
  const stash = useHeroStashStore();

  function closeIfOpen() {
    if (trader.isOpen) closeShopBoard();
  }

  watch(
    [() => heroSpot(hero.heroCoordinates), () => world.currentLocationKey, () => world.engaged],
    closeIfOpen,
  );

  watch(
    () => stash.isOpen,
    (open) => open && closeIfOpen(),
  );

  watch(knowledgePanelMode, (mode) => mode && closeIfOpen());

  function onKeydown(event: KeyboardEvent) {
    if (event.key !== 'Escape' || shopDrag.active) return;
    closeIfOpen();
  }

  onMounted(() => window.addEventListener('keydown', onKeydown));
  onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown));
}
