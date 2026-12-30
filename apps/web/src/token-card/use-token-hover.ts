import { computed, shallowRef, watch, type Ref } from 'vue';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import { coordinateKey } from '@hexoflat/engine/utils/hex-utils';
import type { BoardSnapshot } from '@/services/world/board-snapshot';

type Cell = Readonly<IHexCoordinates>;

interface TokenHoverInput {
  board: Readonly<Ref<Pick<BoardSnapshot, 'boardId' | 'tokens'> | null>>;
  covered: Readonly<Ref<Cell | null>>;
  isPanelOpen: Readonly<Ref<boolean>>;
}

export function useTokenHover({ board, covered, isPanelOpen }: TokenHoverInput) {
  const pointed = shallowRef<Cell | null>(null);

  const cell = computed(() => {
    const at = pointed.value;
    if (!at || isPanelOpen.value) return null;
    return covered.value && coordinateKey(at) === coordinateKey(covered.value) ? null : at;
  });

  const token = computed(() => {
    if (!cell.value) return null;
    const hovered = coordinateKey(cell.value);
    return (
      board.value?.tokens.findLast(({ coordinates }) => coordinateKey(coordinates) === hovered) ??
      null
    );
  });

  function point(at: Cell): void {
    pointed.value = at;
  }

  function leave(): void {
    pointed.value = null;
  }

  watch([() => board.value?.boardId, isPanelOpen], leave, { flush: 'sync' });

  return { cell, token, point, leave };
}
