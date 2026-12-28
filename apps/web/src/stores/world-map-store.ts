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
  readCachedWorld,
  type ServerStepOutcome,
  type WalkCommand,
} from '@/services/world/served-world';
import {
  InvalidBoardSnapshotError,
  applyHeldUpdate,
  heroCellOn,
  type BoardSnapshot,
  type HeldBoardUpdate,
} from '@/services/world/board-snapshot';
import { holdsPlace } from '@/services/world/held-map';
import { defineStore } from 'pinia';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import type { Interaction } from '@hexoflat/engine/token-interaction/interaction-options';
import { useHeroStore } from '@/stores/hero-store';
import type { LocationKey } from '@hexoflat/engine/registry/world-map-registry';
import { heldLocationKey } from '@/services/world/presence-location';

import { initialLocationKey, isHeroEngaged } from '@/stores/world-map-store-helpers';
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
    snapshot: null as BoardSnapshot | null,
    descriptor: null as BoardSnapshot['descriptor'],
    woodCollected: 0,

    currentLocationKey: initialLocationKey(),
    currentMapId: null as string | null,
    worldLoadError: null as WorldLoadError | null,
  }),

  getters: {
    worldLoadFailed: (state): boolean => state.worldLoadError !== null,
    heroCell: (state): Readonly<IHexCoordinates> | null => heroCellOn(state.snapshot),
    engaged: (state): boolean => isHeroEngaged(state.snapshot?.engagement),
  },

  actions: {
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

    interactOnServer(interaction: Interaction): Promise<ServerStepOutcome> {
      return walkOnServerAction(this, useHeroStore(), {
        type: 'WORLD_INTERACT',
        payload: interaction,
      });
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
      if (this.snapshot && holdsPlace(this, update.place)) {
        this.swapMap({ kind: 'updated', served: applyHeldUpdate(this.snapshot, update) });
      }
    },

    clearAllWorlds() {
      forgetAllServerWorlds();
      this.swapMap({ kind: 'cleared' });
    },
  },
});
