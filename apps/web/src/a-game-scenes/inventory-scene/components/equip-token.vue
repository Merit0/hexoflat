<template>
  <div
    v-if="!isDragging"
    class="equip-slot-token"
    :class="{ 'cursor-grab': !isDefaultHandToken }"
    :data-testid="`equip-token-${item.id}`"
    :style="tokenStyle"
    tabindex="0"
    @pointerdown="onPointerDown"
    @mouseenter="showTooltip($event.currentTarget as HTMLElement)"
    @mouseleave="hideItemTooltip()"
    @focus="showTooltip($event.currentTarget as HTMLElement)"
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
const dragHandle = useInventoryDragHandle(() => props.item.id);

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
</style>
