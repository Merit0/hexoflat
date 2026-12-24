import { computed, inject, shallowRef, watch, type InjectionKey, type Ref } from 'vue';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import { coordinateKey, getHexNeighbors } from '@hexoflat/engine/utils/hex-utils';

type Cell = Readonly<IHexCoordinates>;

export interface RingBoard {
  readonly boardId: string;
  readonly hero: Cell | null;
  readonly cells: readonly { readonly coordinates: Cell }[];
  readonly tools: readonly { readonly id: string; readonly kind: string }[];
  readonly tokens: readonly { readonly id: string; readonly coordinates: Cell }[];
}

export type ToolCommand =
  | { type: 'TOOL_PLACE'; payload: { toolId: string; cell: IHexCoordinates } }
  | { type: 'TOOL_RETURN'; payload: Record<string, never> };

interface ToolRingPorts {
  board: Readonly<Ref<RingBoard | null>>;
  inputAllowed: Readonly<Ref<boolean>>;
  send: (command: ToolCommand) => Promise<void>;
}

interface ToolSpot {
  toolId: string;
  cell: Cell;
}

export type ToolRing = ReturnType<typeof createToolRing>;

export const TOOL_RING: InjectionKey<ToolRing> = Symbol('tool-ring');

export function useToolRing(): ToolRing {
  const ring = inject(TOOL_RING, null);
  if (!ring) throw new Error('The map screen provides no tool ring');
  return ring;
}

function isSameSpot(one: ToolSpot | null, other: ToolSpot | null): boolean {
  if (!one || !other) return one === other;
  return one.toolId === other.toolId && coordinateKey(one.cell) === coordinateKey(other.cell);
}

function commandOf(spot: ToolSpot | null): ToolCommand {
  if (!spot) return { type: 'TOOL_RETURN', payload: {} };
  const { columnIndex, rowIndex } = spot.cell;
  return {
    type: 'TOOL_PLACE',
    payload: { toolId: spot.toolId, cell: { columnIndex, rowIndex } },
  };
}

export function createToolRing({ board, inputAllowed, send }: ToolRingPorts) {
  const wanted = shallowRef<{ boardId: string; spot: ToolSpot | null } | null>(null);
  let settling: Promise<void> | null = null;

  const tools = computed(() => board.value?.tools ?? []);
  const places = computed<Cell[]>(() => {
    const held = board.value;
    if (!held?.hero) return [];
    const existing = new Set(held.cells.map(({ coordinates }) => coordinateKey(coordinates)));
    return getHexNeighbors(held.hero).filter((cell) => existing.has(coordinateKey(cell)));
  });
  const served = computed<ToolSpot | null>(() => {
    const token = board.value?.tokens.find(({ id }) => tools.value.some((tool) => tool.id === id));
    return token ? { toolId: token.id, cell: token.coordinates } : null;
  });
  const shown = computed(() => {
    const isWanted = wanted.value && wanted.value.boardId === board.value?.boardId;
    const spot = isWanted ? wanted.value!.spot : served.value;
    const tool = tools.value.find(({ id }) => id === spot?.toolId);
    return spot && tool ? { ...spot, kind: tool.kind } : null;
  });

  async function settle(): Promise<void> {
    try {
      while (wanted.value) {
        const target = wanted.value;
        if (target.boardId === board.value?.boardId && !isSameSpot(target.spot, served.value))
          await send(commandOf(target.spot));
        if (wanted.value === target) wanted.value = null;
      }
    } finally {
      wanted.value = null;
      settling = null;
    }
  }

  function want(spot: ToolSpot | null): void {
    if (!board.value || isSameSpot(spot, shown.value)) return;
    wanted.value = { boardId: board.value.boardId, spot };
    settling ??= Promise.resolve().then(settle);
  }

  const isPlace = (cell: Cell) =>
    places.value.some((place) => coordinateKey(place) === coordinateKey(cell));

  function takeNext(near: Cell): void {
    if (!inputAllowed.value || !tools.value.length || !isPlace(near)) return;
    const out = shown.value;
    const index = tools.value.findIndex(({ id }) => id === out?.toolId);
    const next = tools.value[(index + 1) % tools.value.length];
    want({ toolId: next.id, cell: out?.cell ?? near });
  }

  function place(toolId: string): void {
    const cell = shown.value?.cell ?? places.value.at(0);
    if (!inputAllowed.value || !cell || !tools.value.some(({ id }) => id === toolId)) return;
    want({ toolId, cell });
  }

  function aim(cell: Cell): void {
    const out = shown.value;
    if (!inputAllowed.value || !out || !isPlace(cell)) return;
    want({ toolId: out.toolId, cell });
  }

  function putBack(): void {
    want(null);
  }

  let isOpened = false;
  watch(
    board,
    (first) => {
      if (isOpened || !first) return;
      isOpened = true;
      putBack();
    },
    { immediate: true },
  );

  return { tools, places, shown, settled: () => settling, takeNext, place, aim, putBack };
}
