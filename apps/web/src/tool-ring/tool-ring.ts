import { computed, inject, shallowRef, watch, type InjectionKey, type Ref } from 'vue';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import { coordinateKey, getHexNeighbors } from '@hexoflat/engine/utils/hex-utils';

type Cell = Readonly<IHexCoordinates>;

export interface RingBoard {
  readonly boardId: string;
  readonly hero: Cell | null;
  readonly cells: readonly { readonly coordinates: Cell }[];
  readonly tools: readonly { readonly id: string; readonly kind: string }[];
}

interface ToolRingPorts {
  board: Readonly<Ref<RingBoard | null>>;
  inputAllowed: Readonly<Ref<boolean>>;
}

export type ToolRing = ReturnType<typeof createToolRing>;

export const TOOL_RING: InjectionKey<ToolRing> = Symbol('tool-ring');

export function useToolRing(): ToolRing {
  const ring = inject(TOOL_RING, null);
  if (!ring) throw new Error('The map screen provides no tool ring');
  return ring;
}

export function createToolRing({ board, inputAllowed }: ToolRingPorts) {
  const spot = shallowRef<{ toolId: string; cell: Cell } | null>(null);

  const tools = computed(() => board.value?.tools ?? []);
  const places = computed<Cell[]>(() => {
    const held = board.value;
    if (!held?.hero) return [];
    const existing = new Set(held.cells.map(({ coordinates }) => coordinateKey(coordinates)));
    return getHexNeighbors(held.hero).filter((cell) => existing.has(coordinateKey(cell)));
  });
  const shown = computed(() => {
    const out = spot.value;
    const tool = tools.value.find(({ id }) => id === out?.toolId);
    return out && tool ? { ...out, kind: tool.kind } : null;
  });

  const isPlace = (cell: Cell) =>
    places.value.some((place) => coordinateKey(place) === coordinateKey(cell));

  function takeNext(near: Cell): void {
    if (!inputAllowed.value || !tools.value.length || !isPlace(near)) return;
    const out = shown.value;
    const index = tools.value.findIndex(({ id }) => id === out?.toolId);
    const next = tools.value[(index + 1) % tools.value.length];
    spot.value = { toolId: next.id, cell: out?.cell ?? near };
  }

  function place(toolId: string): void {
    const cell = shown.value?.cell ?? places.value.at(0);
    if (!inputAllowed.value || !cell || !tools.value.some(({ id }) => id === toolId)) return;
    spot.value = { toolId, cell };
  }

  function aim(cell: Cell): void {
    const out = shown.value;
    if (!inputAllowed.value || !out || !isPlace(cell)) return;
    spot.value = { toolId: out.toolId, cell };
  }

  function putBack(): void {
    spot.value = null;
  }

  watch(
    () => {
      const held = board.value;
      return held?.hero ? `${held.boardId} ${coordinateKey(held.hero)}` : null;
    },
    putBack,
    { flush: 'sync' },
  );

  watch(
    shown,
    (tool) => {
      if (!tool) putBack();
    },
    { flush: 'sync' },
  );

  return { tools, places, shown, takeNext, place, aim, putBack };
}
