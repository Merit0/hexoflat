import { announceDelvePuzzleLost } from '@/services/delves/delve-messages';
import { showStepRefusal } from '@/services/hero-movement/land-step';
import { applyWalk } from '@/services/world/apply-walk';
import { updateBoardSnapshot, type BoardSnapshot } from '@/services/world/board-snapshot';
import { axialToOffset } from '@hexoflat/engine/utils/hex-utils';
import type HexMapModel from '@hexoflat/engine/map/models/hex-map-model';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import type { HexTileModel } from '@hexoflat/engine/map/models/hex-tile-model';
import type { LocationKey } from '@hexoflat/engine/registry/world-map-registry';
import type { WorldCommandResult } from '@/services/inventory/inventory-sync';
import {
  changedWorldCoordinates,
  replayEffects,
  buildClientHint,
  hasDueWork,
  installTravelledWorlds,
  refetchServedWorld,
  refusedStep,
  tickServerWorld,
  walkOnServerWorld,
  type ReplayDeps,
  type ServerStepOutcome,
  type WalkCommand,
} from '@/services/world/served-world';
import { i18n } from '@/i18n';
import { containerOpenedOf, planLootFlights } from '@/services/loot/loot-flight';
import { startLootFlights } from '@/services/loot/loot-flight-state';
import { lootRefusalText } from '@/services/loot/loot-rejection';
import { useGameEventsStore } from '@/stores/game-events-store';
import { useGatheringStore } from '@/stores/gathering-store';
import { useHeroToolStore } from '@/stores/hero-tool-store';
import { inventorySession } from '@/services/inventory/inventory-session';
import { holdsMap, holdsPlace } from '@/services/world/held-map';
import { observeMapSwaps, type MapSwap } from '@/stores/active-map-swap';

const SERVER_TICK_BACKOFF_MS = 2000;
let serverTicking = false;
let serverTickPausedUntil = 0;
let refetches = 0;

export type ServerWorldHero = ReplayDeps['hero'] & {
  heroCoordinates: IHexCoordinates | null;
};

export interface ServerWorldHost {
  map: unknown;
  currentMapId: string | null;
  currentLocationKey: LocationKey;
  getTileAt(coordinates: IHexCoordinates): HexTileModel | null;
  markTilesDirty(coordinates: IHexCoordinates[]): void;
  snapshot: BoardSnapshot | null;
  swapMap(swap: MapSwap): void;
  refetchWorld(): Promise<void>;
}

export function applyWorldResultAction(
  host: ServerWorldHost,
  hero: ServerWorldHero,
  result: WorldCommandResult,
): IHexCoordinates[] {
  const board = host.snapshot;
  if (!board || !holdsMap(host, result.mapId)) return [];
  const travelling = result.ok && result.travel && result.walk;
  if (result.replayed && !travelling) {
    void host.refetchWorld();
    return [];
  }
  if (!result.replayed) {
    if (travelling) {
      const plans = result.events.flatMap((event) => {
        const opened = containerOpenedOf([event], axialToOffset);
        return opened ? [planLootFlights(opened)] : [];
      });
      const first = plans[0];
      if (first) {
        startLootFlights({
          ...first,
          flights: plans.flatMap(({ flights }) => flights),
          totalMs: Math.max(...plans.map(({ totalMs }) => totalMs)),
        });
      }
    } else {
      const opened = containerOpenedOf(result.events, axialToOffset);
      if (opened) startLootFlights(planLootFlights(opened));
    }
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
    tileAt: (coordinates) => host.getTileAt(coordinates),
  };
  if (!result.replayed) replayEffects(result.effects, deps);
  if (travelling) {
    installTravelledWorlds(result, (destination) =>
      host.swapMap({ kind: 'served', served: applyWalk(board, result, destination) }),
    );
    return [];
  }
  const changed = changedWorldCoordinates(board.boardId, result);
  host.markTilesDirty(changed);
  return changed;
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

function tickPlaceHeld(host: ServerWorldHost): boolean {
  const presence = inventorySession.presence;
  return !!presence && holdsPlace(host, presence);
}

export async function serverTickAction(host: ServerWorldHost, hero: ServerWorldHero) {
  const from = hero.heroCoordinates;
  const now = Date.now();
  if (!host.map || !host.currentMapId || !from || now < serverTickPausedUntil) return;
  if (!tickPlaceHeld(host)) return;
  if (serverTicking || !hasDueWork(host.map as HexMapModel, now)) return;
  serverTicking = true;
  const mapId = host.currentMapId;
  try {
    const at = { locationKey: host.currentLocationKey, mapId, from };
    const result = await tickServerWorld(at, buildClientHint(useHeroToolStore()));
    if (!result.ok) serverTickPausedUntil = Date.now() + SERVER_TICK_BACKOFF_MS;
    else if (holdsMap(host, mapId)) {
      applyWorldResultAction(host, hero, result);
      const refused = lootRefusalText(result.events, (key) => i18n.global.t(key));
      if (refused) useHeroToolStore().setActionMessage(refused);
    }
  } finally {
    serverTicking = false;
  }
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
  const outcome = await walkOnServerWorld(at, command, (result) => {
    const changed = applyWorldResultAction(host, hero, result);
    if (!result.replayed) announceDelvePuzzleLost(result.events);
    return changed;
  });
  if (outcome.ok && outcome.code) showStepRefusal(outcome.code);
  return outcome;
}
