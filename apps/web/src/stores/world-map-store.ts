import {
  forgetAllServerWorlds,
  rememberServerWorld,
  wasEvicted,
} from '@/services/player/world-sync';
import {
  reloadWorldCache,
  reloadWorldDocument,
  startPlayerSession,
  type WorldCommandResult,
} from '@/services/inventory/inventory-sync';
import {
  installTravelledWorlds,
  readCachedWorld,
  type ServerStepOutcome,
  type WalkCommand,
} from '@/services/world/served-world';
import { takeServerBattleView } from '@/services/battle/battle-server';
import {
  InvalidBoardSnapshotError,
  updateBoardSnapshot,
  type BoardSnapshot,
  type HeldBoardUpdate,
} from '@/services/world/board-snapshot';
import { holdsPlace } from '@/services/world/held-map';
import { defineStore } from 'pinia';
import HexMapModel from '@hexoflat/engine/map/models/hex-map-model';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import { useHeroToolStore } from '@/stores/hero-tool-store';
import { useHeroStore } from '@/stores/hero-store';
import { useGameEventsStore } from '@/stores/game-events-store';
import { useGatheringStore } from '@/stores/gathering-store';
import type { LocationKey } from '@hexoflat/engine/registry/world-map-registry';
import {
  isViewingOtherWorldLocation,
  navigateToLocation,
  routeToLocation,
} from '@/services/world/location-navigator';
import type { HexEngineActionContext } from '@hexoflat/engine';
import type { IWorldMapPort } from '@hexoflat/engine/abstraction/abstract-action';
import { tileDirtyTracker } from '@/render/tile-dirty-tracker';
import { heldLocationKey } from '@/services/world/presence-location';

import { useBattleStore } from '@/stores/battle-store';
import { initialLocationKey, myEngagement } from '@/stores/world-map-store-helpers';
import { inventorySession, LOCAL_HERO_ID } from '@/services/inventory/inventory-session';

import {
  applyWorldResultAction,
  refetchWorldAction,
  walkOnServerAction,
} from '@/stores/server-world-actions';
import {
  claimMapSwap,
  swapActiveMap,
  type MapSwap,
  type WorldLoadError,
} from '@/stores/active-map-swap';
import { respawnHeroAtCampingAction } from '@/stores/camp-respawn-action';
import { isUnsupportedSave } from '@/services/player/save-load-error';

const locationReloads = new Map<LocationKey, Promise<boolean>>();

function cachedSwapOf(locationKey: LocationKey, unsupportedSave = false): MapSwap {
  if (unsupportedSave || inventorySession.unsupportedSave) {
    return { kind: 'missing', locationKey, unsupportedSave: true };
  }
  const served = readCachedWorld(locationKey);
  if (!served) return { kind: 'missing', locationKey };
  return { kind: 'served', served };
}

export const useWorldMapStore = defineStore('world-map-store', {
  state: () => ({
    map: null as HexMapModel | null,
    snapshot: null as BoardSnapshot | null,
    descriptor: null as BoardSnapshot['descriptor'],
    woodCollected: 0,

    currentLocationKey: initialLocationKey(),
    currentMapId: null as string | null,
    worldLoadError: null as WorldLoadError | null,

    // Bumped whenever dirtyTileIds gains entries — the render layer watches
    // this (cheap, shallow) instead of deep-watching the tiles array itself.
    dirtyTick: 0,
  }),

  getters: {
    worldLoadFailed: (state): boolean => state.worldLoadError !== null,
  },

  actions: {
    /**
     * Builds the port context @hexoflat/engine's applyCommand needs. The
     * `worldMap` port reads whether a battle is open from battle-store;
     * navigation (goToLocation) stays here — tracked
     * follow-up debt per docs/MIGRATION-PLAN.md Phase 2 (staged scope) to
     * move this off Pinia stores entirely.
     */
    buildEngineContext(): HexEngineActionContext {
      const battleStore = useBattleStore();
      const worldMap: IWorldMapPort = {
        get combatActive() {
          return battleStore.inBattle;
        },
      };

      return {
        heroToolStore: useHeroToolStore(),
        hero: useHeroStore(),
        gathering: useGatheringStore(),
        events: useGameEventsStore(),
        worldMap,
        navigate: (locationKey) => navigateToLocation(locationKey),
      };
    },

    markTileDirty(coordinates: IHexCoordinates) {
      tileDirtyTracker.add(coordinates);
      this.dirtyTick += 1;
    },

    markTilesDirty(coordinatesList: IHexCoordinates[]) {
      if (!coordinatesList.length) return;
      tileDirtyTracker.addMany(coordinatesList);
      this.dirtyTick += 1;
    },

    markAllTilesDirty() {
      if (!this.snapshot) return;
      tileDirtyTracker.addMany(this.snapshot.cells.map((cell) => cell.coordinates));
      this.dirtyTick += 1;
    },

    // Called once per render flush by the tiles-layer watcher — hands over
    // the accumulated ids and clears them so the next mutation starts fresh.
    consumeDirtyTileIds(): Set<string> {
      return tileDirtyTracker.consume();
    },

    async respawnHeroAtCamping(result: WorldCommandResult) {
      await respawnHeroAtCampingAction(this, result, {
        events: useGameEventsStore(),
        battle: useBattleStore(),
        installTravel: installTravelledWorlds,
        isViewingOtherWorldLocation,
        routeToLocation,
      });
    },

    bootstrapWorld() {
      const heroStore = useHeroStore();

      const locationKey = heldLocationKey() ?? heroStore.nav.locationKey;
      if (this.isShowing(locationKey)) return;

      this.goToLocation(locationKey);
    },

    isShowing(locationKey: LocationKey): boolean {
      return this.currentMapId !== null && this.currentLocationKey === locationKey;
    },

    goToLocation(locationKey: LocationKey) {
      this.loadLocationMap(locationKey);
    },

    loadLocationMap(locationKey: LocationKey) {
      if (wasEvicted(locationKey) && !readCachedWorld(locationKey)) {
        void this.reloadLocationMap(locationKey);
        return;
      }
      this.swapMap(cachedSwapOf(locationKey));
    },

    reloadLocationMap(locationKey: LocationKey): Promise<boolean> {
      const ticket = claimMapSwap();
      let request = locationReloads.get(locationKey);
      if (!request) {
        request = reloadWorldDocument(locationKey)
          .then(
            () => false,
            (error: unknown) => {
              if (error instanceof InvalidBoardSnapshotError) throw error;
              return isUnsupportedSave(error);
            },
          )
          .finally(() => locationReloads.delete(locationKey));
        locationReloads.set(locationKey, request);
      }
      return request
        .then(
          (unsupportedSave) => {
            const applied = ticket.latest();
            if (applied) this.swapMap(cachedSwapOf(locationKey, unsupportedSave));
            return applied;
          },
          (error: unknown) => {
            if (!(error instanceof InvalidBoardSnapshotError)) throw error;
            if (ticket.latest()) this.failWorldLoad(locationKey);
            return false;
          },
        )
        .finally(() => ticket.settle());
    },

    failWorldLoad(locationKey?: LocationKey) {
      this.swapMap({
        kind: 'missing',
        locationKey: locationKey ?? this.currentLocationKey,
        unsupportedSave: this.worldLoadError === 'unsupported-save',
      });
    },

    swapMap(swap: MapSwap) {
      swapActiveMap(this, swap, {
        hero: useHeroStore(),
        restoreBattle: (engagement) =>
          useBattleStore().restore(myEngagement(engagement), takeServerBattleView()),
      });
    },

    async retryWorldLoad(locationKey?: LocationKey) {
      if (this.worldLoadError === 'unsupported-save' && inventorySession.status === 'connecting') {
        return;
      }
      const target = locationKey ?? this.currentLocationKey;
      const ticket = claimMapSwap();
      try {
        if (inventorySession.status === 'offline' && inventorySession.heroId !== LOCAL_HERO_ID) {
          await startPlayerSession(inventorySession.heroId);
          if (ticket.latest()) this.goToLocation(heldLocationKey() ?? target);
          return;
        }
        await reloadWorldCache();
        if (ticket.latest()) this.goToLocation(target);
      } catch (error) {
        if (!isUnsupportedSave(error)) throw error;
        if (ticket.latest())
          this.swapMap({ kind: 'missing', locationKey: target, unsupportedSave: true });
      } finally {
        ticket.settle();
      }
    },

    stepOnServer(coordinates: IHexCoordinates): Promise<ServerStepOutcome> {
      return this.walkOnServer({ type: 'WORLD_MOVE_TO', payload: { target: coordinates } });
    },

    walkOnServer(command: WalkCommand): Promise<ServerStepOutcome> {
      return walkOnServerAction(this, useHeroStore(), command);
    },

    cacheServedWorld() {
      if (this.snapshot) rememberServerWorld(this.snapshot);
    },

    refetchWorld() {
      return refetchWorldAction(this);
    },

    applyWorldResult(result: WorldCommandResult) {
      applyWorldResultAction(this, useHeroStore(), result);
    },

    applyBoardProjection(update: HeldBoardUpdate) {
      if (this.snapshot && holdsPlace(this, update.hero)) {
        this.swapMap({ kind: 'updated', served: updateBoardSnapshot(this.snapshot, update) });
      }
    },

    clearAllWorlds() {
      forgetAllServerWorlds();
      this.swapMap({ kind: 'cleared' });
      useBattleStore().close();
    },
  },
});
