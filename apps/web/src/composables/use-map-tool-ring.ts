import { computed, onBeforeUnmount, onMounted, provide, watch } from 'vue';
import { closeEffortStep, effortQuestion } from '@/composables/use-effort-step';
import { useHandSlots } from '@/composables/use-hand-slots';
import { inventoryDragState } from '@/composables/use-inventory-drag';
import { knowledgePanelMode } from '@/composables/use-knowledge-panel';
import { useHeroInventoryStore } from '@/stores/hero-inventory-store';
import { useHeroStashStore } from '@/stores/hero-stash-store';
import { useHeroStore } from '@/stores/hero-store';
import { useOverlayStore } from '@/stores/overlay-store';
import { useTraderStore } from '@/stores/trader-store';
import { useUiSettingsStore } from '@/stores/ui-settings-store';
import { useWorldMapStore } from '@/stores/world-map-store';
import { createToolRing, TOOL_RING, type ToolRing } from '@/tool-ring/tool-ring';

export function useMapToolRing(): ToolRing {
  const world = useWorldMapStore();
  const hero = useHeroStore();
  const inventory = useHeroInventoryStore();
  const stash = useHeroStashStore();
  const trader = useTraderStore();
  const overlay = useOverlayStore();
  const settings = useUiSettingsStore();
  const handSlots = useHandSlots();
  const isRingOn = computed(() => !import.meta.env.DEV || settings.toolRingEnabled);

  const isPanelOpen = computed(
    () =>
      knowledgePanelMode.value !== null ||
      stash.isOpen ||
      trader.isOpen ||
      overlay.stack.length > 0,
  );
  const isEscapeTaken = () =>
    isPanelOpen.value || inventory.selectedItemId !== null || inventoryDragState.isDragging;

  const ring = createToolRing({
    board: computed(() =>
      isRingOn.value && world.snapshot
        ? { ...world.snapshot, hero: world.heroCell, tools: handSlots.value }
        : null,
    ),
    inputAllowed: computed(() => !hero.isHeroMoving && !isPanelOpen.value),
  });
  provide(TOOL_RING, ring);
  watch(
    () => new Map(handSlots.value.map(({ id, slotKey }) => [id, slotKey])),
    (slotOf, slotBefore) => {
      const toolId = ring.shown.value?.toolId;
      if (toolId && slotOf.get(toolId) !== slotBefore.get(toolId)) ring.putBack();
    },
    { flush: 'sync' },
  );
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
