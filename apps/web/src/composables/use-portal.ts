import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import type { WorldCommandResult } from '@/services/inventory/inventory-sync';
import { keepStaleAnswer, portalCommandOnServer } from '@/services/world/served-world';
import { holdsMap, isRecoveredRefusal } from '@/services/world/held-map';
import { inventorySession } from '@/services/inventory/inventory-session';
import { useGameEventsStore } from '@/stores/game-events-store';
import { useHeroStore } from '@/stores/hero-store';
import { useWorldMapStore } from '@/stores/world-map-store';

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

  return {
    openPortal: (target: IHexCoordinates) => submitPortalCommand(() => openPortal(target)),
  };
}
