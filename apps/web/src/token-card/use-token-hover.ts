import { computed, shallowRef, watch, type Ref } from 'vue';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import { coordinateKey } from '@hexoflat/engine/utils/hex-utils';
import type { BoardSnapshot } from '@/services/world/board-snapshot';

type Cell = Readonly<IHexCoordinates>;

interface TokenHoverInput {
  board: Readonly<Ref<Pick<BoardSnapshot, 'boardId' | 'tokens'> | null>>;
  isPanelOpen: Readonly<Ref<boolean>>;
}

export function useTokenHover({ board, isPanelOpen }: TokenHoverInput) {
  const cell = shallowRef<Cell | null>(null);

  const token = computed(() => {
    if (!cell.value || isPanelOpen.value) return null;
    const hovered = coordinateKey(cell.value);
    return (
      board.value?.tokens.findLast(({ coordinates }) => coordinateKey(coordinates) === hovered) ??
      null
    );
  });

  function point(at: Cell): void {
    cell.value = at;
  }

  function leave(): void {
    cell.value = null;
  }

  watch([() => board.value?.boardId, isPanelOpen], leave, { flush: 'sync' });

  return { token, point, leave };
}
