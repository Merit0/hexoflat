import { applyWalk } from '@/services/world/apply-walk';
import {
  heroCellOn,
  updateBoardSnapshot,
  parseBoardSnapshot,
  type BoardSnapshot,
} from '@/services/world/board-snapshot';
import type { LocationKey } from '@hexoflat/engine/registry/world-map-registry';
import type { WorldCommandResult } from '@/services/inventory/inventory-sync';
import {
  replayEffects,
  installTravelledWorlds,
  refetchServedWorld,
  refusedStep,
  walkOnServerWorld,
  type InteractCommand,
  type ReplayDeps,
  type ServerStepOutcome,
  type WalkCommand,
} from '@/services/world/served-world';
import { useGameEventsStore } from '@/stores/game-events-store';
import { holdsMap, holdsPlace } from '@/services/world/held-map';
import { observeMapSwaps, type MapSwap } from '@/stores/active-map-swap';

let refetches = 0;

export type ServerWorldHero = ReplayDeps['hero'];

export interface ServerWorldHost {
  currentMapId: string | null;
  currentLocationKey: LocationKey;
  snapshot: BoardSnapshot | null;
  swapMap(swap: MapSwap): void;
  refetchWorld(): Promise<void>;
}

export function applyWorldResultAction(
  host: ServerWorldHost,
  hero: ServerWorldHero,
  result: WorldCommandResult,
): LocationKey | null {
  const board = host.snapshot;
  if (!board || !holdsMap(host, result.mapId)) return null;
  const travelling = result.ok && result.travel;
  if (result.replayed && !travelling) {
    void host.refetchWorld();
    return null;
  }
  if (result.ok && !travelling && result.touched?.length) {
    installTravelledWorlds(result);
    const changed = result.touched.find(({ locationKey }) => locationKey === board.locationKey);
    if (changed) {
      host.swapMap({ kind: 'refetched', served: parseBoardSnapshot(changed.world) });
      return null;
    }
  }
  if (result.ok && !travelling) {
    const served = result.walk ? applyWalk(board, result) : updateBoardSnapshot(board, result);
    host.swapMap({ kind: 'updated', served });
  }
  const deps: ReplayDeps = {
    events: useGameEventsStore(),
    hero,
  };
  if (!result.replayed) replayEffects(result.effects, deps);
  if (travelling) {
    return installTravelledWorlds(result, (served) => host.swapMap({ kind: 'served', served }));
  }
  return null;
}

export async function refetchWorldAction(host: ServerWorldHost) {
  if (!host.currentMapId) return;
  refetches += 1;
  const mine = refetches;
  const unchanged = observeMapSwaps();
  const document = await refetchServedWorld();
  if (mine !== refetches || !unchanged() || !document) return;
  host.swapMap(
    holdsPlace(host, { locationKey: document.locationKey, mapId: document.boardId })
      ? { kind: 'refetched', served: document }
      : { kind: 'served', served: document },
  );
}

export async function walkOnServerAction(
  host: ServerWorldHost,
  hero: ServerWorldHero,
  command: WalkCommand | InteractCommand,
): Promise<ServerStepOutcome> {
  if (!host.currentMapId || !heroCellOn(host.snapshot)) return refusedStep('NO_WORLD');
  const mapId = host.currentMapId;
  const at = {
    locationKey: host.currentLocationKey,
    mapId,
    heldBoard: () => (holdsMap(host, mapId) ? host.snapshot : null),
  };
  return walkOnServerWorld(at, command, (result) => {
    const destination = applyWorldResultAction(host, hero, result);
    return destination;
  });
}
