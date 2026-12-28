import { teleportProjection } from '@/services/world/portal-projection';
import { computed, shallowRef, watch } from 'vue';
import { resolveInventoryView } from '@hexoflat/engine/utils/inventory/traits-resolver';
import {
  resolveItemTooltip,
  type ItemTooltipView,
} from '@hexoflat/engine/utils/inventory/item-tooltip';
import type { SkillRanks } from '@hexoflat/engine/skills/skill-rules';
import { tokenHeartPoints } from '@hexoflat/engine/combat/heart-points';
import { itemTokenTypeOf } from '@hexoflat/engine/content/token-type-rules';
import type { ItemToken } from '@hexoflat/engine/tokens/token-schema';
import { tokenLightName } from '@/render/token-look';
import { useHeroStore } from '@/stores/hero-store';
import { useHeroInventoryStore, type InventoryItem } from '@/stores/hero-inventory-store';
import { useHeroStashStore } from '@/stores/hero-stash-store';
import { inventoryDragState } from '@/composables/use-inventory-drag';
import { stashDrag } from '@/composables/stash-drag-state';

const SHOW_DELAY_MS = 120;
const SIDE_GAP_PX = 16;
const EDGE_MARGIN_PX = 24;

export interface TooltipPrice {
  kind: 'buy' | 'sell' | 'buyback';
  coins: number;
  affordable: boolean;
}

export interface TooltipExtra {
  item?: InventoryItem;
  price?: TooltipPrice | null;
}

export type InventoryTooltipView = ItemTooltipView & { token?: ItemToken };

export function withToken(
  view: ItemTooltipView,
  token: ItemToken | undefined,
): InventoryTooltipView {
  if (!token) return view;
  return {
    ...view,
    token,
    dimension: token.dimension,
    tokenType: itemTokenTypeOf(token),
    lightName: tokenLightName(token),
    hearts: tokenHeartPoints(token),
  };
}

export interface TooltipTarget extends TooltipExtra {
  itemId: string;
  rect: DOMRect;
}

export interface TooltipSize {
  width: number;
  height: number;
}

export interface TooltipViewport {
  width: number;
  height: number;
}

const target = shallowRef<TooltipTarget | null>(null);
let showTimer: number | null = null;

function clearShowTimer() {
  if (showTimer !== null) window.clearTimeout(showTimer);
  showTimer = null;
}

export function computeTooltipPosition(
  rect: Pick<DOMRect, 'left' | 'right' | 'top' | 'height'>,
  size: TooltipSize,
  viewport: TooltipViewport,
): { left: number; top: number } {
  const fitsRight = rect.right + SIDE_GAP_PX + size.width <= viewport.width - EDGE_MARGIN_PX;
  const left = fitsRight
    ? rect.right + SIDE_GAP_PX
    : Math.max(EDGE_MARGIN_PX, rect.left - SIDE_GAP_PX - size.width);
  const centered = rect.top + rect.height / 2 - size.height / 2;
  const maxTop = Math.max(EDGE_MARGIN_PX, viewport.height - EDGE_MARGIN_PX - size.height);
  const top = Math.min(Math.max(centered, EDGE_MARGIN_PX), maxTop);
  return { left, top };
}

export function hideItemTooltip() {
  clearShowTimer();
  target.value = null;
}

function isTooltipSuppressed(): boolean {
  return (
    inventoryDragState.isDragging ||
    stashDrag.active ||
    useHeroInventoryStore().selectedItemId !== null
  );
}

export function showItemTooltip(itemId: string, element: HTMLElement, extra: TooltipExtra = {}) {
  clearShowTimer();
  if (isTooltipSuppressed()) return;
  showTimer = window.setTimeout(() => {
    showTimer = null;
    if (isTooltipSuppressed()) return;
    target.value = { ...extra, itemId, rect: element.getBoundingClientRect() };
  }, SHOW_DELAY_MS);
}

export function resolveInventoryItemTooltip(
  inventory: ReturnType<typeof useHeroInventoryStore>,
  item: InventoryItem,
  skills?: SkillRanks,
): InventoryTooltipView {
  const equippedItems = inventory.equippedItems;
  const equipSlot = resolveInventoryView(item.key).equipSlot;
  const equipped = item.slotKey.startsWith('eq:');
  const compareWith =
    !equipped && equipSlot
      ? Object.values(equippedItems).find(
          (entry) => entry && resolveInventoryView(entry.key).equipSlot === equipSlot,
        )?.key
      : undefined;
  const view = resolveItemTooltip(item.key, {
    equipped,
    compareWith,
    amount: item.amount,
    skills,
    teleport: teleportProjection.value,
  });
  return withToken(view, item.token);
}

export function useItemTooltip() {
  const inventory = useHeroInventoryStore();
  const heroStore = useHeroStore();
  const stash = useHeroStashStore();

  const view = computed<InventoryTooltipView | null>(() => {
    if (!target.value) return null;
    const id = target.value.itemId;
    const item =
      target.value.item ??
      inventory.items.find((entry) => entry.id === id) ??
      stash.cells.find((cell) => cell?.id === id);
    return item ? resolveInventoryItemTooltip(inventory, item, heroStore.knowledge?.skills) : null;
  });

  watch(
    () => inventoryDragState.isDragging,
    (dragging) => {
      if (dragging) hideItemTooltip();
    },
  );

  const price = computed(() => (view.value ? (target.value?.price ?? null) : null));

  return { target, view, price };
}
