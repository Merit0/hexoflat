<template>
  <div
    v-if="!isDragging"
    class="equip-slot-token"
    :class="{ 'cursor-grab': !isDefaultHandToken }"
    :data-testid="`equip-token-${item.id}`"
    :style="tokenStyle"
    tabindex="0"
    @pointerdown="onPointerDown"
    @mouseenter="onMouseEnter"
    @mouseleave="onMouseLeave"
    @focus="showTooltip($event.currentTarget as HTMLElement)"
    @blur="hideItemTooltip()"
    @focusin="isUseOpen = true"
    @focusout="onFocusOut"
    @click="isUseOpen = true"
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
      v-if="isTool"
      v-show="isUseOpen"
      class="use-button"
      type="button"
      :data-testid="`equip-token-use-button-${item.id}`"
      @click.stop="useTool"
    >
      {{ t('tool.use') }}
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
import { computed, inject, onBeforeUnmount, ref, type CSSProperties } from 'vue';
import { useI18n } from 'vue-i18n';
import { useWorldMapStore } from '@/stores/world-map-store';
import { useBannerMessageStore } from '@/stores/banner-message-store';
import { teleportProjection } from '@/services/world/portal-projection';
import { isCampLocation } from '@hexoflat/engine/registry/location-key';
import { TOOL_RING } from '@/tool-ring/tool-ring';
import { showsCounter } from '@/composables/item-counter';
import { useHeroInventoryStore, type InventoryItem } from '@/stores/hero-inventory-store';
import { itemLook } from '@/render/token-look';
import { HEXOBJECT_KEYS } from '@hexoflat/engine/registry/hexobjects-registry';
import { inventoryDragState, useInventoryDragHandle } from '@/composables/use-inventory-drag';
import { hideItemTooltip, showItemTooltip } from '@/composables/use-item-tooltip';

const props = defineProps<{
  item: InventoryItem;
}>();

onBeforeUnmount(hideItemTooltip);

const inventoryStore = useHeroInventoryStore();
const world = useWorldMapStore();
const banner = useBannerMessageStore();
const dragHandle = useInventoryDragHandle(() => props.item.id);

const { t } = useI18n();
const ring = inject(TOOL_RING, null);
const isTool = computed(() => ring?.tools.value.some(({ id }) => id === props.item.id) ?? false);
const isUseOpen = ref(false);

const isDragging = computed(() => inventoryDragState.draggingId === props.item.id);
const rotation = computed(() => inventoryStore.ensureRotation(props.item.id));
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

function showTooltip(element: HTMLElement) {
  const extra = isDefaultHandToken.value ? { item: props.item } : {};
  showItemTooltip(props.item.id, element, extra);
}

function onMouseEnter({ currentTarget }: MouseEvent) {
  isUseOpen.value = true;
  showTooltip(currentTarget as HTMLElement);
}

function onMouseLeave() {
  isUseOpen.value = false;
  hideItemTooltip();
}

function onFocusOut({ currentTarget, relatedTarget }: FocusEvent) {
  const isInside =
    relatedTarget instanceof Node && (currentTarget as HTMLElement).contains(relatedTarget);
  if (!isInside) isUseOpen.value = false;
}

function useTool() {
  isUseOpen.value = false;
  if (props.item.key !== HEXOBJECT_KEYS.HERO_PORTAL) {
    ring?.place(props.item.id);
    return;
  }
  const board = world.snapshot;
  if (board && isCampLocation(board.locationKey))
    return banner.showMessage(t('moveBlocked.scrollInCamp'));
  if (!teleportProjection.value) return banner.showMessage(t('moveBlocked.teleportLocked'));
  if (board?.tokens.some((token) => token.kind === HEXOBJECT_KEYS.HERO_PORTAL_ENDPOINT))
    return banner.showMessage(t('moveBlocked.portalAlreadyOpen'));
  const target = board?.cellOptions?.find((option) => option.toolId === props.item.id)?.cell;
  if (!target) return banner.showMessage(t('moveBlocked.noPortalSpace'));
  ring?.place(props.item.id, target);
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

.use-button {
  position: absolute;
  z-index: 11;
  bottom: 24%;
  left: 50%;
  min-width: 52px;
  height: 22px;
  padding: 0 10px;
  transform: translateX(-50%) rotate(calc(var(--rot) * -1));
  border: 1px solid rgba(255, 230, 170, 0.45);
  border-radius: 999px;
  background: linear-gradient(180deg, rgba(36, 27, 17, 0.94), rgba(18, 12, 8, 0.96));
  color: rgba(255, 236, 186, 0.96);
  font-size: 10px;
  font-weight: 900;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  cursor: pointer;
}

.equip-slot-token:hover .use-button {
  transform: translateX(-50%);
}
</style>
