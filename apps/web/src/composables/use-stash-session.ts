import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import { coordinateKey } from '@hexoflat/engine/utils/hex-utils';
import { onBeforeUnmount, onMounted, watch } from 'vue';
import { knowledgePanelMode } from '@/composables/use-knowledge-panel';
import { closeStashBoard } from '@/composables/use-stash-board';
import { stashDrag } from '@/composables/stash-drag-state';
import { useHeroStashStore } from '@/stores/hero-stash-store';
import { useHeroStore } from '@/stores/hero-store';
import { useWorldMapStore } from '@/stores/world-map-store';

function heroSpot(coordinates: IHexCoordinates | null): string {
  return coordinates ? coordinateKey(coordinates) : 'none';
}

/**
 * The open stash belongs to the hero standing at the chest: it closes when the hero walks away,
 * leaves the location, a battle starts, the Book of Will opens or Escape is pressed.
 */
export function useStashSession() {
  const stash = useHeroStashStore();
  const hero = useHeroStore();
  const world = useWorldMapStore();

  watch(
    [
      () => heroSpot(hero.heroCoordinates),
      () => world.currentLocationKey,
      () => world.engaged,
      () => knowledgePanelMode.value,
    ],
    () => {
      if (stash.isOpen) closeStashBoard();
    },
  );

  function onKeydown(event: KeyboardEvent) {
    if (event.key === 'Escape' && stash.isOpen && !stashDrag.active) closeStashBoard();
  }

  onMounted(() => window.addEventListener('keydown', onKeydown));
  onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown));
}
