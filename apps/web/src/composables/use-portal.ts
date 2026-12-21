import { computed } from 'vue';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import { activeDelveEntrance } from '@/services/delves/delve-projection';
import { announceDelveClosed } from '@/services/delves/delve-messages';
import type { WorldCommandResult } from '@/services/inventory/inventory-sync';
import {
  installTravelledWorlds,
  keepStaleAnswer,
  portalCommandOnServer,
} from '@/services/world/served-world';
import { holdsMap, isRecoveredRefusal } from '@/services/world/held-map';
import { routeToLocation } from '@/services/world/location-navigator';
import { inventorySession } from '@/services/inventory/inventory-session';
import { useGameEventsStore } from '@/stores/game-events-store';
import { useHeroStore } from '@/stores/hero-store';
import { useWorldMapStore } from '@/stores/world-map-store';
import { useBattleStore } from '@/stores/battle-store';
import { i18n } from '@/i18n';

interface PortalOutcome {
  ok: boolean;
  reason?: string;
}

let portalCommandPending = false;

async function submitPortalCommand(command: () => Promise<PortalOutcome>): Promise<PortalOutcome> {
  if (portalCommandPending) return { ok: false };
  portalCommandPending = true;
  try {
    return await command();
  } finally {
    portalCommandPending = false;
  }
}

export function usePortal() {
  const heroStore = useHeroStore();
  const worldStore = useWorldMapStore();
  const battleStore = useBattleStore();
  const fleeQuote = computed(() => {
    const battle = battleStore.projection;
    const closedUntilDay = activeDelveEntrance.value?.fleeUntilDay;
    if (!battle || battle.phase === 'ended' || closedUntilDay === undefined) return null;
    return { battleId: battle.id, closedUntilDay };
  });

  function droppedPortalAnswer(result: WorldCommandResult): boolean {
    if (isRecoveredRefusal(result.code)) return true;
    if (holdsMap(worldStore, result.mapId)) return false;
    keepStaleAnswer(result);
    return true;
  }

  function currentPlace() {
    const board = worldStore.snapshot;
    if (!board?.heroCoordinates) return null;
    return {
      locationKey: board.locationKey,
      mapId: board.boardId,
      from: { ...board.heroCoordinates },
    };
  }

  async function openPortal(target: IHexCoordinates): Promise<PortalOutcome> {
    const at = currentPlace();
    if (!at) return { ok: false, reason: 'NO_LOCATION' };
    const result = await portalCommandOnServer(at, 'WORLD_PORTAL_OPEN', { target });
    if (droppedPortalAnswer(result)) return { ok: false };
    if (!result.ok) return { ok: false, reason: result.code ?? 'NO_LOCATION' };
    worldStore.applyWorldResult(result);
    heroStore.knowledge = inventorySession.knowledge;
    worldStore.cacheServedWorld();
    useGameEventsStore().push(heroStore.hero.name, 'opened a portal', 'MAP');
    return { ok: true };
  }

  async function fleeDelve(): Promise<PortalOutcome> {
    const at = currentPlace();
    const quote = fleeQuote.value;
    if (!at) return { ok: false, reason: 'NO_LOCATION' };
    if (!quote) return { ok: false, reason: 'IN_COMBAT' };
    if (!window.confirm(i18n.global.t('delve.fleeConfirm', { n: quote.closedUntilDay }))) {
      return { ok: false };
    }

    const result = await portalCommandOnServer(at, 'WORLD_PORTAL_FLEE', { ...quote });
    if (droppedPortalAnswer(result)) return { ok: false };
    if (!result.ok) return { ok: false, reason: result.code ?? 'NO_LOCATION' };
    const destination = installTravelledWorlds(result);
    if (!destination) return { ok: false };
    worldStore.goToLocation(destination);
    await routeToLocation(destination);
    announceDelveClosed(result.events);
    return { ok: true };
  }

  return {
    openPortal: (target: IHexCoordinates) => submitPortalCommand(() => openPortal(target)),
    fleeQuote,
    fleeDelve: () => submitPortalCommand(fleeDelve),
  };
}
