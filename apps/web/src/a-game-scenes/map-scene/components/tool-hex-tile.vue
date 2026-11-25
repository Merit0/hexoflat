<template>
  <tool-hex-anchor
    v-slot="{ flipped }"
    :at="anchor"
    :hero-hex="heroToolStore.heroHex"
    :tile-width="tileWidth"
    :tile-height="tileHeight"
    data-testid="tool-hex-tile"
  >
    <tool-hex-face
      :icon-path="toolIconPath"
      :flipped="flipped"
      :working="isWorking"
      :label="bestActionLabel"
      :read="isReadAction"
      :denied="denied"
      :can-afford="canAffordBest"
      @act="executeAction"
      @hide="emit('hide')"
    />
    <div
      v-if="isWorking && !isReading && !isOpeningStash && !isOpeningShop"
      class="time-chip label"
      data-testid="tool-working-timer"
    >
      {{ secondsLeft }}s
    </div>
  </tool-hex-anchor>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import ToolHexFace from '@/components/gui/tool-hex/tool-hex-face.vue';
import ToolHexAnchor from '@/components/gui/tool-hex/tool-hex-anchor.vue';
import { openQuestObject } from '@/composables/open-quest-object';
import { openKnowledgePanel } from '@/composables/use-knowledge-panel';
import { openStashBoard } from '@/composables/use-stash-board';
import { unlockNextChest } from '@/services/inventory/stash-transfer';
import { useHeroStashStore } from '@/stores/hero-stash-store';
import { STASH_MAX_CHESTS } from '@hexoflat/engine/inventory/stash-constants';
import { useWillPricing } from '@/composables/use-will-pricing';
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useHeroToolStore } from '@/stores/hero-tool-store';
import {
  resolveActions,
  type ResolvedAction,
} from '@hexoflat/engine/game-resolvers/interactions-resolver';
import { useWorldMapStore } from '@/stores/world-map-store';
import { useBattleStore } from '@/stores/battle-store';
import { ACTION_TYPE_MAP } from '@hexoflat/engine/registry/action-starters-registry';
import { HexTileModel } from '@hexoflat/engine/map/models/hex-tile-model';
import { getPrototype, getMeta } from '@hexoflat/engine';
import { HEXOBJECT_KEYS } from '@hexoflat/engine/registry/hexobjects-registry';
import { useHeroStore } from '@/stores/hero-store';
import { useHeroInventoryStore } from '@/stores/hero-inventory-store';
import { toolKeyOfItem } from '@/composables/hand-tools';
import { useBookReading } from '@/composables/use-book-reading';
import { useStashOpening } from '@/composables/use-stash-opening';
import { traderAtStall, useShopOpening } from '@/composables/use-shop-opening';
import { openShopBoard } from '@/composables/use-shop-board';
import { usePortal } from '@/composables/use-portal';
import { portalRefusalText } from '@/composables/use-portal-messages';
import { EHexobjectGroup } from '@hexoflat/engine/abstraction/hexobject-abstraction';
import { THeroToolKey } from '@hexoflat/engine/content/equipment.content';
import { EHexActionType } from '@hexoflat/engine/enums/hex-action-type';
import { applySquadEvents } from '@/services/squads/squad-flow';
import { confirmDelveEntry } from '@/composables/use-delve-entry';
import { announceDelveClosed, delveRefusalText } from '@/services/delves/delve-messages';
import { lootRefusalText } from '@/services/loot/loot-rejection';
import { asSquad } from '@hexoflat/engine/squads/squad-state';
import { objectActionDestination } from '@hexoflat/engine/map/object-transition';

defineProps<{
  tileWidth: number;
  tileHeight: number;
}>();

const emit = defineEmits<{
  (e: 'hide'): void;
}>();

const i18n = useI18n();
const { t } = i18n;
const heroToolStore = useHeroToolStore();
const worldMapStore = useWorldMapStore();
const battleStore = useBattleStore();
const heroStore = useHeroStore();
const pricing = useWillPricing();
const portal = usePortal();

const activeToolKey = computed<THeroToolKey | null>(() => heroToolStore.activeTool);

const hoveredTile = computed<HexTileModel | null>(() => {
  const c = heroToolStore.hover;
  const map = worldMapStore.map;
  if (!c || !map) return null;

  const tiles = map.tiles as HexTileModel[];
  return (
    tiles.find(
      (t: HexTileModel) =>
        t.coordinates.columnIndex === c.columnIndex && t.coordinates.rowIndex === c.rowIndex,
    ) ?? null
  );
});

const { isReading, anchor: bookAnchor } = useBookReading(activeToolKey);
const { isOpening: isOpeningStash, anchor: stashAnchor } = useStashOpening(activeToolKey);
const { isOpening: isOpeningShop, anchor: shopAnchor } = useShopOpening(activeToolKey);
const anchor = computed(() =>
  isOpeningStash.value
    ? stashAnchor.value
    : isOpeningShop.value
      ? shopAnchor.value
      : bookAnchor.value,
);

const toolIconPath = computed(
  () => getPrototype(activeToolKey.value ?? HEXOBJECT_KEYS.HAND).spritePath ?? '',
);

const isScrollTool = computed(() => activeToolKey.value === HEXOBJECT_KEYS.RETURN_SCROLL);
const isCoinsTool = computed(() => activeToolKey.value === HEXOBJECT_KEYS.COINS);
const stashStore = useHeroStashStore();

function actionsForTool(tool: THeroToolKey, tile: HexTileModel | null): ResolvedAction[] {
  if (tool === HEXOBJECT_KEYS.RETURN_SCROLL) {
    const preview = tile ? portal.previewOpen(tile.coordinates) : null;
    const offersUse =
      !!preview &&
      (preview.ok || preview.reason === 'INSUFFICIENT_WILL' || preview.reason === 'NOT_AN_ANGEL');
    return offersUse
      ? [{ actioType: 'USE', label: t('tool.use'), priority: 100 } satisfies ResolvedAction]
      : [];
  }

  if (tool === HEXOBJECT_KEYS.COINS) {
    const atStashChest = tile?.hexobject?.hexobjectKey === HEXOBJECT_KEYS.STASH_CHEST;
    const hasLockedChest = stashStore.chests < STASH_MAX_CHESTS;
    return atStashChest && hasLockedChest
      ? [{ actioType: 'USE', label: t('stash.unlock'), priority: 95 } satisfies ResolvedAction]
      : [];
  }

  if (!tile?.hexobject) return [];

  if (tile.hexobject.groupType === EHexobjectGroup.CONSTRUCTION) {
    if (!tile.hexobject.isInteractable) return [];
  }

  return resolveActions(tool, tile.hexobject);
}

const inventoryStore = useHeroInventoryStore();

const handTools = computed(() => {
  const keys = (['weapon', 'shield'] as const)
    .map((slot) => toolKeyOfItem(inventoryStore.equippedItems[slot]?.key))
    .filter((key): key is THeroToolKey => key !== null);
  return [...new Set(keys)];
});

function topPriority(tool: THeroToolKey, tile: HexTileModel | null): number {
  return actionsForTool(tool, tile).reduce((best, action) => Math.max(best, action.priority), -1);
}

watch(
  () =>
    [
      hoveredTile.value,
      handTools.value,
      heroToolStore.isDragging,
      isReading.value,
      isOpeningStash.value,
      isOpeningShop.value,
    ] as const,
  ([tile, tools, dragging]) => {
    const current = activeToolKey.value;
    if (!dragging || !tile || !current || battleStore.inBattle || heroToolStore.isLocked) return;
    if (isReading.value || isOpeningStash.value || isOpeningShop.value) return;

    let best = current;
    let bestPriority = topPriority(current, tile);
    for (const tool of tools) {
      const priority = topPriority(tool, tile);
      const beatsHandOnTie =
        bestPriority >= 0 &&
        priority === bestPriority &&
        best === HEXOBJECT_KEYS.HAND &&
        tool !== HEXOBJECT_KEYS.HAND;
      if (priority > bestPriority || beatsHandOnTie) {
        best = tool;
        bestPriority = priority;
      }
    }
    if (best !== current) heroToolStore.activeTool = best;
  },
  { immediate: true },
);

const portalPreview = computed(() => {
  const tile = hoveredTile.value;
  if (!isScrollTool.value || !tile) return null;
  return portal.previewOpen(tile.coordinates);
});

const resolvedActions = computed(() => {
  return activeToolKey.value ? actionsForTool(activeToolKey.value, hoveredTile.value) : [];
});

const bestAction = computed<ResolvedAction | null>(() => {
  const actions = resolvedActions.value;
  if (!actions.length) return null;

  return actions.reduce<ResolvedAction | null>(
    (best, a) => (!best || a.priority > best.priority ? a : best),
    null,
  );
});

const isReadAction = computed(
  () =>
    (hoveredTile.value?.hexobject?.hexobjectKey === HEXOBJECT_KEYS.KNOWLEDGE_BOOK ||
      hoveredTile.value?.hexobject?.hexobjectKey === HEXOBJECT_KEYS.QUEST_BOARD) &&
    activeToolKey.value === HEXOBJECT_KEYS.HAND,
);
const bestActionLabel = computed(() => {
  if (!bestAction.value) return null;
  if (isScrollTool.value || isCoinsTool.value) return bestAction.value.label;
  const object = hoveredTile.value?.hexobject;
  if (isReadAction.value) return t('tool.read');
  const isHandOnBuilding =
    activeToolKey.value === HEXOBJECT_KEYS.HAND &&
    object?.groupType === EHexobjectGroup.CONSTRUCTION &&
    !getMeta(object.hexobjectKey)?.heal;
  if (
    bestAction.value.actioType === 'ENTER' ||
    object?.hexobjectKey === HEXOBJECT_KEYS.TRADER_STALL
  )
    return t('tool.enter');
  if (isHandOnBuilding) return t('tool.open');
  const label = bestAction.value.label;
  return i18n.te(label) ? t(label) : label;
});

const bestActionCost = computed(() =>
  isCoinsTool.value
    ? 0
    : isScrollTool.value
      ? (portalPreview.value?.cost ?? 0)
      : pricing.costOf(
          hoveredTile.value,
          bestAction.value ? ACTION_TYPE_MAP[bestAction.value.actioType] : undefined,
        ),
);
const canAffordBest = computed(() => pricing.canAfford(bestActionCost.value));

watch(
  resolvedActions,
  (actions) => {
    heroToolStore.setResolvedActions(actions);
  },
  { immediate: true },
);

const pendingAction = computed(() => hoveredTile.value?.pendingAction ?? null);

const now = ref(Date.now());
let timer: number | null = null;

watch(
  () => pendingAction.value?.endsAt ?? null,
  (endsAt) => {
    if (timer) {
      window.clearInterval(timer);
      timer = null;
    }
    if (!endsAt) return;

    timer = window.setInterval(() => (now.value = Date.now()), 200);
  },
  { immediate: true },
);

onBeforeUnmount(() => {
  if (deniedTimer) window.clearTimeout(deniedTimer);
  if (timer) window.clearInterval(timer);
});

const isWorking = computed(() => {
  if (isReading.value || isOpeningStash.value || isOpeningShop.value) return true;
  const a = pendingAction.value;
  if (!a?.endsAt) return false;

  return now.value < a.endsAt;
});

const secondsLeft = computed(() => {
  const a = pendingAction.value;
  if (!a?.endsAt) return 0;

  if (a.type === EHexActionType.USE && a.hexobjectKey === HEXOBJECT_KEYS.FIREPLACE) {
    const maxHp = Math.max(1, heroStore.heroHpMax);
    const currentHp = Math.max(0, Math.min(maxHp, Number(heroStore.hero.currentHealth ?? 0)));
    const missingHp = Math.max(0, maxHp - currentHp);
    const currentCycleSeconds = Math.ceil(Math.max(0, a.endsAt - now.value) / 1000);

    if (missingHp <= 1) {
      return currentCycleSeconds;
    }

    return currentCycleSeconds + (missingHp - 1) * 10;
  }

  return Math.ceil(Math.max(0, a.endsAt - now.value) / 1000);
});

const denied = ref(false);
let deniedTimer: number | null = null;
function flashDenied() {
  denied.value = true;
  if (deniedTimer) window.clearTimeout(deniedTimer);
  deniedTimer = window.setTimeout(() => (denied.value = false), 200);
}

function unlockWithCoins() {
  const result = unlockNextChest(
    heroStore.heroCoordinates
      ? { locationKey: worldMapStore.currentLocationKey, coordinates: heroStore.heroCoordinates }
      : null,
  );
  if (result.ok) {
    heroToolStore.setActionMessage(t('stash.pay.unlocked'), null, null, 'success');
    return;
  }
  flashDenied();
  if (result.reason === 'CAMP_CHEST_NOT_CLAIMED') {
    heroToolStore.setActionMessage(t('stash.pay.openFirst'));
    return;
  }
  if (result.reason === 'STASH_LOCKED') {
    heroToolStore.setActionMessage(t('stash.error.STASH_LOCKED'));
    return;
  }
  heroToolStore.setActionMessage(t('stash.pay.notEnough'), 'coins', result.price);
}

async function executeAction() {
  const tile = hoveredTile.value;
  const best = bestAction.value;
  if (!tile || !best || !activeToolKey.value) return;
  if (!canAffordBest.value) {
    flashDenied();
    heroToolStore.setActionMessage(t('knowledge.insufficientWill'), 'will', bestActionCost.value);
    return;
  }

  if (isCoinsTool.value) {
    unlockWithCoins();
    return;
  }

  if (isScrollTool.value) {
    const preview = portalPreview.value;
    const previewCost = preview?.cost ?? null;
    const oneWay = !!preview?.ok && preview.oneWay;
    const opened = await portal.openPortal(tile.coordinates);
    if (!opened.ok && opened.reason) {
      flashDenied();
      heroToolStore.setActionMessage(
        portalRefusalText(opened.reason),
        opened.reason === 'INSUFFICIENT_WILL' ? 'will' : null,
        opened.reason === 'INSUFFICIENT_WILL' ? previewCost : null,
      );
    } else if (opened.ok && oneWay) {
      heroToolStore.setActionMessage(t('portal.oneWay'));
    }
    return;
  }

  const actionType = ACTION_TYPE_MAP[best.actioType];
  if (!actionType) return;

  if (objectActionDestination(tile.hexobject, actionType)?.type === 'PORTAL') {
    const entered = await portal.enterPortal();
    if (!entered.ok && entered.reason) {
      flashDenied();
      heroToolStore.setActionMessage(portalRefusalText(entered.reason));
    }
    return;
  }

  if (tile.hexobject?.hexobjectKey === 'knowledge-book') {
    if (await heroStore.knowledgeAction({ kind: 'open' })) {
      openKnowledgePanel('hall');
    } else {
      flashDenied();
      heroToolStore.setActionMessage(t('moveBlocked.hallUnavailable'));
    }
    return;
  }

  if (openQuestObject(tile.hexobject)) return;

  if (tile.hexobject?.hexobjectKey === HEXOBJECT_KEYS.STASH_CHEST) {
    await openStashBoard();
    return;
  }

  const stallTrader = traderAtStall(tile.hexobject?.hexobjectKey);
  if (stallTrader) {
    openShopBoard(stallTrader);
    return;
  }

  if (!(await confirmDelveEntry(tile, actionType))) return;

  const onSquad = !!asSquad(tile.hexobject);
  const res = await worldMapStore.executeHexAction(tile, actionType, activeToolKey.value);
  const squadRejection = onSquad ? applySquadEvents(res.events) : null;
  const refusal =
    squadRejection ??
    delveRefusalText(res.events, t) ??
    lootRefusalText(res.events, t) ??
    res.message;

  if (!res.ok && refusal) {
    flashDenied();
    heroToolStore.setActionMessage(refusal);
  }
  announceDelveClosed(res.events);
}
</script>

<style scoped>
.time-chip {
  position: absolute;
  bottom: 10px;
  left: 50%;
  transform: translateX(-50%) scale(0.9);
  transform-herohex: center bottom;

  z-index: 121;
  min-width: 38px;
  text-align: center;

  padding: 6px 10px;
  border-radius: 999px;
  background: rgba(0, 0, 0, 0.62);
  border: 1px solid rgba(255, 255, 255, 0.18);
  color: #f2e9d3;
  font-weight: 900;
  font-size: 11px;
  letter-spacing: 0.08em;
  pointer-events: none;
}
</style>
