import { tokenAtHex, tokenOn } from '@hexoflat/engine/world/token-commands';
import type { DomainEvent } from '@hexoflat/engine/commands/types';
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
import { InvalidBoardSnapshotError, type BoardSnapshot } from '@/services/world/board-snapshot';
import { defineStore } from 'pinia';
import HexMapModel from '@hexoflat/engine/map/models/hex-map-model';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import { HexTileModel } from '@hexoflat/engine/map/models/hex-tile-model';
import { useHeroToolStore } from '@/stores/hero-tool-store';
import { HEXOBJECT_KEYS } from '@hexoflat/engine/registry/hexobjects-registry';
import { useHeroStore } from '@/stores/hero-store';
import { useGameEventsStore } from '@/stores/game-events-store';
import { useGatheringStore } from '@/stores/gathering-store';
import type { LocationKey } from '@hexoflat/engine/registry/world-map-registry';
import { CAMP_LOCATION } from '@hexoflat/engine/registry/location-key';
import type { ClientEngagement } from '@hexoflat/engine/squads/engagement';
import {
  isViewingOtherWorldLocation,
  navigateToLocation,
  routeToLocation,
} from '@/services/world/location-navigator';
import { THeroToolKey } from '@hexoflat/engine/content/equipment.content';
import type { HexEngineActionContext } from '@hexoflat/engine';
import type { IWorldMapPort } from '@hexoflat/engine/abstraction/abstract-action';
import { EHexActionType } from '@hexoflat/engine/enums/hex-action-type';
import { tileDirtyTracker } from '@/render/tile-dirty-tracker';
import { worldLoop } from '@/services/world/world-loop';
import { heldLocationKey } from '@/services/world/presence-location';

import { useBattleStore } from '@/stores/battle-store';
import { inventorySession, LOCAL_HERO_ID } from '@/services/inventory/inventory-session';

import {
  applyWorldResultAction,
  refetchWorldAction,
  serverTickAction,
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

function initialLocationKey(): LocationKey {
  return CAMP_LOCATION;
}

function servedEngagement(
  engagement: ClientEngagement | null | undefined,
  map: HexMapModel | null,
  heroId: string,
): ClientEngagement | null {
  if (!engagement || !map || !engagement.heroIds.includes(heroId)) return null;
  return engagement;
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

    async executeHexAction(
      tile: HexTileModel,
      actionType: EHexActionType,
      toolKey: THeroToolKey,
    ): Promise<{ ok: boolean; message?: string; events: DomainEvent[] }> {
      if (!this.map) return { ok: false, message: 'No active map.', events: [] };

      const events = await useHeroStore().startHexAction({
        type: 'START_HEX_ACTION',
        payload: {
          heroId: useHeroStore().hero.id,
          coordinates: tile.coordinates,
          actionType,
          toolKey,
          now: Date.now(),
        },
      });
      this.markTileDirty(tile.coordinates);

      if (!events) return { ok: false, message: 'Will is unavailable.', events: [] };
      if (events.some((e) => e.type === 'HEX_ACTION_STARTED')) {
        return { ok: true, events };
      }

      const rejected = events.find((e) => e.type === 'HEX_ACTION_START_REJECTED') as
        { type: 'HEX_ACTION_START_REJECTED'; payload: { message: string } } | undefined;

      return { ok: false, message: rejected?.payload.message, events };
    },

    getTileAt(coords: IHexCoordinates): HexTileModel | null {
      return (
        (this.map as HexMapModel | null)?.tiles.find(
          (tile) =>
            tile.coordinates.columnIndex === coords.columnIndex &&
            tile.coordinates.rowIndex === coords.rowIndex,
        ) ?? null
      );
    },

    getTileToken(tile: Pick<HexTileModel, 'coordinates'> | null | undefined) {
      return tile && this.map ? tokenAtHex(this.map as HexMapModel, tile.coordinates) : null;
    },

    hasGraveMarker() {
      if (!this.map) return false;
      const map = this.map as HexMapModel;
      return map.tiles.some((tile) => tokenOn(map, tile)?.hexobjectKey === HEXOBJECT_KEYS.GRAVE);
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
          useBattleStore().restore(
            servedEngagement(engagement, this.map as HexMapModel | null, inventorySession.heroId),
            takeServerBattleView(),
          ),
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
      return this.walkOnServer({ type: 'WORLD_STEP', payload: { target: coordinates } });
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

    serverTick() {
      return serverTickAction(this, useHeroStore());
    },

    startWorldLoop() {
      worldLoop.start(() => {
        if (!this.map || !this.currentMapId) return;
        void this.serverTick();
      });
    },

    stopWorldLoop() {
      worldLoop.stop();
    },

    clearAllWorlds() {
      forgetAllServerWorlds();
      this.swapMap({ kind: 'cleared' });
      useBattleStore().close();
    },
  },
});
