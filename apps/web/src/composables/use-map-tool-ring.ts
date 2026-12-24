import { computed, onBeforeUnmount, onMounted, provide, watch } from 'vue';
import { closeEffortStep, effortQuestion } from '@/composables/use-effort-step';
import { inventoryDragState } from '@/composables/use-inventory-drag';
import { knowledgePanelMode } from '@/composables/use-knowledge-panel';
import { showStepRefusal } from '@/services/hero-movement/land-step';
import { ensurePresence, sendWorldCommand } from '@/services/inventory/inventory-sync';
import { holdsMap } from '@/services/world/held-map';
import { keepStaleAnswer } from '@/services/world/served-world';
import { useHeroInventoryStore } from '@/stores/hero-inventory-store';
import { useHeroStashStore } from '@/stores/hero-stash-store';
import { useHeroStore } from '@/stores/hero-store';
import { useOverlayStore } from '@/stores/overlay-store';
import { useTraderStore } from '@/stores/trader-store';
import { useWorldMapStore } from '@/stores/world-map-store';
import { createToolRing, TOOL_RING, type ToolCommand, type ToolRing } from '@/tool-ring/tool-ring';

export function useMapToolRing(): ToolRing {
  const world = useWorldMapStore();
  const hero = useHeroStore();
  const inventory = useHeroInventoryStore();
  const stash = useHeroStashStore();
  const trader = useTraderStore();
  const overlay = useOverlayStore();

  const isPanelOpen = computed(
    () =>
      knowledgePanelMode.value !== null ||
      stash.isOpen ||
      trader.isOpen ||
      overlay.stack.length > 0,
  );
  const isEscapeTaken = () =>
    isPanelOpen.value || inventory.selectedItemId !== null || inventoryDragState.isDragging;

  async function send({ type, payload }: ToolCommand): Promise<void> {
    const board = world.snapshot;
    if (!board) return;
    const { locationKey, boardId: mapId } = board;
    if (!(await ensurePresence({ locationKey, mapId }))) return;
    const result = await sendWorldCommand(type, { expectedMapId: mapId, ...payload });
    if (!holdsMap(world, mapId)) {
      keepStaleAnswer(result);
      return;
    }
    world.applyWorldResult(result);
    if (result.ok) return;
    showStepRefusal(result.code);
    await world.refetchWorld();
  }

  const ring = createToolRing({
    board: computed(() => world.snapshot && { ...world.snapshot, hero: world.heroCell }),
    inputAllowed: computed(() => !hero.isHeroMoving && !isPanelOpen.value),
    send,
  });
  provide(TOOL_RING, ring);
  watch(
    () => ring.shown.value !== null && effortQuestion.value !== null,
    (isToolOverQuestion) => {
      if (isToolOverQuestion) closeEffortStep();
    },
  );

  function onKeyDown(event: KeyboardEvent): void {
    if (event.key !== 'Escape' || !ring.shown.value || isEscapeTaken()) return;
    event.preventDefault();
    ring.putBack();
  }
  onMounted(() => window.addEventListener('keydown', onKeyDown, { capture: true }));
  onBeforeUnmount(() => window.removeEventListener('keydown', onKeyDown, { capture: true }));

  return ring;
}
