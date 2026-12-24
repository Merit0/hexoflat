import {
  computed,
  effectScope,
  onBeforeUnmount,
  onMounted,
  provide,
  shallowRef,
  watch,
  type EffectScope,
  type Ref,
} from 'vue';
import { i18n } from '@/i18n';
import { closeEffortStep, effortQuestion } from '@/composables/use-effort-step';
import { inventoryDragState } from '@/composables/use-inventory-drag';
import { knowledgePanelMode } from '@/composables/use-knowledge-panel';
import { showStepRefusal } from '@/services/hero-movement/land-step';
import { inventorySession } from '@/services/inventory/inventory-session';
import { ensurePresence, sendWorldCommand } from '@/services/inventory/inventory-sync';
import { holdsMap } from '@/services/world/held-map';
import { keepStaleAnswer } from '@/services/world/served-world';
import { useBannerMessageStore } from '@/stores/banner-message-store';
import { useHeroInventoryStore } from '@/stores/hero-inventory-store';
import { useHeroStashStore } from '@/stores/hero-stash-store';
import { useHeroStore } from '@/stores/hero-store';
import { useOverlayStore } from '@/stores/overlay-store';
import { useTraderStore } from '@/stores/trader-store';
import { useUiSettingsStore } from '@/stores/ui-settings-store';
import { useWorldMapStore } from '@/stores/world-map-store';
import { createToolRing, TOOL_RING, type ToolCommand, type ToolRing } from '@/tool-ring/tool-ring';

interface SwitchableRing {
  isOn: Readonly<Ref<boolean>>;
  hasBoard: () => boolean;
  create: () => ToolRing;
  onStillOut: () => void;
}

function useSwitchableRing({ isOn, hasBoard, create, onStillOut }: SwitchableRing): ToolRing {
  const current = shallowRef<ToolRing | null>(null);
  let scope: EffectScope | null = null;

  function open(): void {
    if (current.value) return;
    scope = effectScope(true);
    current.value = scope.run(create)!;
  }
  function remove(): void {
    scope?.stop();
    current.value = null;
  }
  async function close(ring: ToolRing): Promise<void> {
    ring.putBack();
    try {
      await ring.settled();
    } finally {
      if (!isOn.value && current.value === ring) {
        if (ring.shown.value) onStillOut();
        else remove();
      }
    }
  }

  open();
  watch(
    [isOn, hasBoard],
    ([on, isBoardOpen]) => {
      if (on) open();
      else if (current.value && isBoardOpen) return close(current.value);
    },
    { immediate: true },
  );
  onBeforeUnmount(remove);

  return {
    tools: computed(() => current.value?.tools.value ?? []),
    places: computed(() => current.value?.places.value ?? []),
    shown: computed(() => current.value?.shown.value ?? null),
    settled: () => current.value?.settled() ?? null,
    takeNext: (near) => current.value?.takeNext(near),
    place: (toolId) => current.value?.place(toolId),
    aim: (cell) => current.value?.aim(cell),
    putBack: () => current.value?.putBack(),
  };
}

export function useMapToolRing(): ToolRing {
  const world = useWorldMapStore();
  const hero = useHeroStore();
  const inventory = useHeroInventoryStore();
  const stash = useHeroStashStore();
  const trader = useTraderStore();
  const overlay = useOverlayStore();
  const settings = useUiSettingsStore();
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

  function keepRing(): void {
    settings.setToolRingEnabled(true);
    if (inventorySession.status === 'live') return;
    const reason = inventorySession.status === 'taken-over' ? 'takenOver' : 'offline';
    useBannerMessageStore().showMessage(i18n.global.t(`player.sync.${reason}`));
  }

  const ring = useSwitchableRing({
    isOn: isRingOn,
    hasBoard: () => world.snapshot !== null,
    create: () =>
      createToolRing({
        board: computed(() => world.snapshot && { ...world.snapshot, hero: world.heroCell }),
        inputAllowed: computed(() => isRingOn.value && !hero.isHeroMoving && !isPanelOpen.value),
        send,
      }),
    onStillOut: keepRing,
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
