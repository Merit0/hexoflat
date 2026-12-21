<template>
  <div
    v-if="!isDragging"
    class="equip-slot-token cursor-grab"
    :data-testid="`equip-token-${item.id}`"
    :class="{
      'is-usable-tool': isUsableTool,
    }"
    :style="tokenStyle"
    tabindex="0"
    @pointerdown="onPointerDown"
    @click="useToolToken()"
    @mouseenter="showItemTooltip(item.id, $event.currentTarget as HTMLElement)"
    @mouseleave="hideItemTooltip()"
    @focus="showItemTooltip(item.id, $event.currentTarget as HTMLElement)"
    @blur="hideItemTooltip()"
  >
    <div class="icon" :style="iconStyle"></div>

    <span
      v-if="showsCounter(item)"
      class="amount"
      :data-testid="`equip-amount-${item.id}`"
      aria-hidden="true"
      >{{ item.amount }}</span
    >

    <button
      v-if="isUsableTool"
      class="hex-use-btn"
      :class="{ 'is-blocked': blockedInBattle }"
      :data-testid="`equip-token-use-button-${item.id}`"
      type="button"
      @click.stop="useToolToken()"
      @pointerdown.stop
    >
      USE
    </button>
  </div>

  <Teleport to="body">
    <div
      v-if="isDragging"
      class="equip-slot-token cursor-grab drag-ghost"
      :data-testid="`equip-token-${item.id}-drag-ghost`"
      :style="dragGhostStyle"
    >
      <div class="icon" :style="iconStyle"></div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, type CSSProperties } from 'vue';
import { useI18n } from 'vue-i18n';
import { battleItemOfHexobject } from '@hexoflat/engine/battle/battle-catalogue';
import { getHexNeighbors } from '@hexoflat/engine/utils/hex-utils';
import { toolKeyOfItem } from '@/composables/hand-tools';
import { showsCounter } from '@/composables/item-counter';
import { useHeroInventoryStore, type InventoryItem } from '@/stores/hero-inventory-store';
import { itemLook } from '@/render/token-look';
import { EHexobjectGroup } from '@hexoflat/engine/abstraction/hexobject-abstraction';
import { HEXOBJECT_KEYS } from '@hexoflat/engine/registry/hexobjects-registry';
import { useHeroToolStore } from '@/stores/hero-tool-store';
import { useBattleStore } from '@/stores/battle-store';
import { usePortal } from '@/composables/use-portal';
import { portalRefusalText } from '@/composables/use-portal-messages';
import { activateBattleHand } from '@/composables/use-battle-view';
import { collectHero } from '@/composables/battle-collect';
import { useActiveMapContext } from '@/composables/use-active-map-context';
import { useOverlayStore } from '@/stores/overlay-store';
import { THeroToolKey } from '@hexoflat/engine/content/equipment.content';
import { inventoryDragState, useInventoryDragHandle } from '@/composables/use-inventory-drag';
import { hideItemTooltip, showItemTooltip } from '@/composables/use-item-tooltip';

const props = defineProps<{
  item: InventoryItem;
}>();

onBeforeUnmount(hideItemTooltip);

const inventoryStore = useHeroInventoryStore();
const heroToolStore = useHeroToolStore();
const activeMap = useActiveMapContext();
const overlayStore = useOverlayStore();
const battleStore = useBattleStore();
const portal = usePortal();
const { t } = useI18n();
const dragHandle = useInventoryDragHandle(() => props.item.id);

const isDragging = computed(() => inventoryDragState.draggingId === props.item.id);
const rotation = computed(() => inventoryStore.ensureRotation(props.item.id));
const isUsableTool = computed(() => {
  if (activeMap.value.kind === 'world' && props.item.key !== HEXOBJECT_KEYS.RETURN_SCROLL) {
    return false;
  }
  return (
    (props.item.type === EHexobjectGroup.TOOL ||
      props.item.type === EHexobjectGroup.EQUIPMENT ||
      props.item.key === HEXOBJECT_KEYS.RETURN_SCROLL ||
      props.item.key === HEXOBJECT_KEYS.COINS) &&
    isHandSlotKey(props.item.slotKey)
  );
});

const tokenStyle = computed(() => ({
  '--rot': `${rotation.value}deg`,
}));

const isDefaultHandToken = computed(() => props.item.key === HEXOBJECT_KEYS.HAND);

const look = computed(() => itemLook(props.item));

const iconStyle = computed(() => ({
  backgroundImage: look.value.sprite ? `url("${look.value.sprite}")` : 'none',
}));

const dragGhostStyle = computed<CSSProperties>(() => ({
  position: 'fixed',
  left: `${inventoryDragState.dragPointerX - inventoryDragState.dragOffsetX}px`,
  top: `${inventoryDragState.dragPointerY - inventoryDragState.dragOffsetY}px`,
  width: `${inventoryDragState.dragWidth}px`,
  height: `${inventoryDragState.dragHeight}px`,
  transform: 'translate(0, 0) scale(1.05)',
  zIndex: 9999,
  pointerEvents: 'none',
}));

function resolveToolType(): THeroToolKey | null {
  return toolKeyOfItem(props.item.key);
}

const blockedInBattle = computed(
  () =>
    battleStore.isOpen &&
    !(
      props.item.key === HEXOBJECT_KEYS.HAND &&
      collectHero(battleStore.projection, battleStore.localHeroIds)
    ) &&
    !(props.item.key === HEXOBJECT_KEYS.RETURN_SCROLL && portal.fleeQuote.value) &&
    !battleItemOfHexobject(props.item.key),
);

function showPortalOutcome(result: Awaited<ReturnType<typeof portal.openPortal>>) {
  if (result.ok) {
    overlayStore.closeOverlay();
    return;
  }
  if (!result.reason) return;
  const message = portalRefusalText(result.reason);
  if (message) heroToolStore.setActionMessage(message);
}

async function useToolToken() {
  if (!isUsableTool.value) return;

  if (blockedInBattle.value) {
    heroToolStore.setActionMessage(t('battle.warn.notInBattle'));
    return;
  }

  if (battleStore.isOpen) {
    if (props.item.key === HEXOBJECT_KEYS.RETURN_SCROLL) {
      showPortalOutcome(await portal.fleeDelve());
      return;
    }
    activateBattleHand(props.item.slotKey === 'eq:weapon' ? 'right' : 'left');
    return;
  }

  const map = activeMap.value;
  if (!map.heroPosition) return;

  if (map.kind === 'world' && props.item.key === HEXOBJECT_KEYS.RETURN_SCROLL) {
    const [target] = getHexNeighbors(map.heroPosition);
    showPortalOutcome(await portal.openPortal(target));
    return;
  }

  if (map.kind !== 'quest') return;
  const toolType = resolveToolType();
  if (!toolType) return;

  heroToolStore.useTool(toolType, map.heroPosition, null, props.item.id);
  overlayStore.closeOverlay();
}

function isHandSlotKey(slotKey: string) {
  return slotKey === 'eq:weapon' || slotKey === 'eq:shield';
}

function onPointerDown(e: PointerEvent) {
  // дефолтну руку не драгати
  if (isDefaultHandToken.value) return;

  dragHandle.onPointerDown(e);
}
</script>

<style scoped>
.equip-slot-token {
  position: absolute;
  inset: 5%;
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 2;
  user-select: none;
  touch-action: none;
  transform: rotate(var(--rot));
  transform-origin: center center;
  transition:
    transform 0.08s linear,
    filter 0.12s ease;
}

.equip-slot-token:hover {
  transform: scale(1.05);
  filter: brightness(1.06);
}

.drag-ghost {
  inset: auto;
  transition: none !important;
  filter: brightness(1.12) drop-shadow(0 10px 20px rgba(0, 0, 0, 0.45));
}

.icon {
  position: relative;
  width: 100%;
  height: 100%;
  background-position: center;
  background-repeat: no-repeat;
  background-size: cover;
  filter: drop-shadow(0 10px 14px rgba(0, 0, 0, 0.45));
}

.equip-slot-token.is-usable-tool:hover .hex-use-btn {
  opacity: 0.7;
  pointer-events: auto;
  transform: translateX(-50%) scale(calc(1 / 1.05));
}

.amount {
  position: absolute;
  z-index: 10;
  left: 50%;
  bottom: 14%;
  transform: translateX(-50%) rotate(calc(var(--rot) * -1));
  padding: 1px 5px;
  border-radius: 999px;
  background: rgba(0, 0, 0, 0.55);
  border: 1px solid rgba(255, 255, 255, 0.12);
  color: rgba(255, 255, 255, 0.9);
  font-weight: 900;
  font-size: 11px;
  pointer-events: none;
}

.hex-use-btn {
  position: absolute;
  inset: auto auto 24% 50%;
  transform: translateX(-50%) rotate(calc(var(--rot) * -1));
  min-width: 52px;
  height: 22px;
  padding: 0 10px;
  border: 1px solid rgba(255, 230, 170, 0.45);
  border-radius: 999px;
  background: linear-gradient(180deg, rgba(36, 27, 17, 0.94), rgba(18, 12, 8, 0.96));
  color: rgba(255, 236, 186, 0.96);
  font-size: 10px;
  font-weight: 900;
  letter-spacing: 0.12em;
  cursor: pointer;
  opacity: 0;
  pointer-events: none;
  box-shadow:
    0 6px 16px rgba(0, 0, 0, 0.45),
    0 0 0 1px rgba(255, 255, 255, 0.04) inset;
  transition:
    opacity 0.12s ease,
    transform 0.08s linear,
    filter 0.12s ease;
}

.hex-use-btn.is-blocked {
  opacity: 0.55;
  cursor: not-allowed;
}

.hex-use-btn:hover {
  filter: brightness(1.08);
}
</style>
