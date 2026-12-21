import { announceDelvePuzzleLost } from '@/services/delves/delve-messages';
import { applyWalk } from '@/services/world/apply-walk';
import { updateBoardSnapshot, type BoardSnapshot } from '@/services/world/board-snapshot';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import type { LocationKey } from '@hexoflat/engine/registry/world-map-registry';
import type { WorldCommandResult } from '@/services/inventory/inventory-sync';
import {
  changedWorldCoordinates,
  replayEffects,
  installTravelledWorlds,
  refetchServedWorld,
  refusedStep,
  walkOnServerWorld,
  type ReplayDeps,
  type ServerStepOutcome,
  type WalkCommand,
} from '@/services/world/served-world';
import { useGameEventsStore } from '@/stores/game-events-store';
import { useGatheringStore } from '@/stores/gathering-store';
import { useHeroToolStore } from '@/stores/hero-tool-store';
import { holdsMap, holdsPlace } from '@/services/world/held-map';
import { observeMapSwaps, type MapSwap } from '@/stores/active-map-swap';

let refetches = 0;

export type ServerWorldHero = ReplayDeps['hero'] & {
  heroCoordinates: IHexCoordinates | null;
};

export interface ServerWorldHost {
  currentMapId: string | null;
  currentLocationKey: LocationKey;
  markTilesDirty(coordinates: IHexCoordinates[]): void;
  snapshot: BoardSnapshot | null;
  swapMap(swap: MapSwap): void;
  refetchWorld(): Promise<void>;
}

export function applyWorldResultAction(
  host: ServerWorldHost,
  hero: ServerWorldHero,
  result: WorldCommandResult,
): { changed: IHexCoordinates[]; destination?: LocationKey | null } {
  const board = host.snapshot;
  if (!board || !holdsMap(host, result.mapId)) return { changed: [] };
  const travelling = result.ok && result.travel && result.walk;
  if (result.replayed && !travelling) {
    void host.refetchWorld();
    return { changed: [] };
  }
  if (result.ok && !travelling) {
    const served = result.walk ? applyWalk(board, result) : updateBoardSnapshot(board, result);
    host.swapMap({ kind: 'updated', served });
  }
  const deps: ReplayDeps = {
    tool: useHeroToolStore(),
    gathering: useGatheringStore(),
    events: useGameEventsStore(),
    hero,
  };
  if (!result.replayed) replayEffects(result.effects, deps);
  if (travelling) {
    const destination = installTravelledWorlds(result, (served) =>
      host.swapMap({ kind: 'served', served }),
    );
    return { changed: [], destination };
  }
  const changed = changedWorldCoordinates(board.boardId, result);
  host.markTilesDirty(changed);
  return { changed };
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
  command: WalkCommand,
): Promise<ServerStepOutcome> {
  if (!host.snapshot || !host.currentMapId || !hero.heroCoordinates) return refusedStep('NO_WORLD');
  const mapId = host.currentMapId;
  const at = {
    locationKey: host.currentLocationKey,
    mapId,
    heldBoard: () => (holdsMap(host, mapId) ? host.snapshot : null),
  };
  return walkOnServerWorld(at, command, (result) => {
    const applied = applyWorldResultAction(host, hero, result);
    if (!result.replayed) announceDelvePuzzleLost(result.events);
    return applied.destination;
  });
}
