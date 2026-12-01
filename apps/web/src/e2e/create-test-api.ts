import { isTerrainPassable } from '@hexoflat/engine/boards/terrain';
import { KNOWLEDGE_RULES } from '@hexoflat/engine/knowledge/math';
import { EHexobjectGroup } from '@hexoflat/engine/abstraction/hexobject-abstraction';
import {
  ensurePresence,
  pushHealthFixture,
  pushKnowledgeFixture,
} from '@/services/inventory/inventory-sync';
import { coordinateKey, getHexNeighbors, hexDistance } from '@hexoflat/engine/utils/hex-utils';
import { asSquad } from '@hexoflat/engine/squads/squad-state';
import {
  tileWorldCenter,
  worldToScreen,
  type BoardCamera,
  type PaneSize,
} from '@/render/board-camera';
import { useWorldMapStore } from '@/stores/world-map-store';
import { useHeroStore } from '@/stores/hero-store';
import { useHeroInventoryStore, WILL_SLOT_KEY } from '@/stores/hero-inventory-store';
import { useHeroToolStore } from '@/stores/hero-tool-store';
import { skillIdSchema } from '@hexoflat/engine/skills/skill-content';
import { usePortal } from '@/composables/use-portal';
import type { THexobjectKey } from '@hexoflat/engine/registry/hexobjects-registry';
import { applyTileDiffs, type TileDiff } from '@hexoflat/engine/world/tile-diff';
import { apiClient } from '@/api/client';
import { inventorySession } from '@/services/inventory/inventory-session';
import type HexMapModel from '@hexoflat/engine/map/models/hex-map-model';
import { battleTestHooks } from './battle-hooks';
import { stashTestApi } from './stash-hooks';
import { shopTestApi } from './shop-hooks';
import { questTestApi } from './quest-hooks';
import { lootTestApi } from './loot-hooks';
import { inventoryTestApi } from './inventory-hooks';
import { harvestTestApi } from './harvest-hooks';
import { fogTestApi } from './fog-hooks';
import { tokenRouteTestApi } from './token-route-hooks';
import { eventsTestApi } from './events-hooks';
import { delveTestApi } from './delve-hooks';
import { heroMotionTestApi } from './hero-motion-hooks';
import { findTilesWithKeyIn, relocateHero } from './relocate-hooks';
import { walkRoute, type WalkRouteOptions } from './walk-route';
import { renderStats } from '@/render/render-stats';
import type {
  HexoflatTestApi,
  TestGridSize,
  TestHeroHealth,
  TestHexCoordinates,
  TestTerrainHex,
  TestPortalPreview,
  TestTileFraction,
} from '@/e2e/test-api.types';

async function placeHexobjectOnServer(
  worldStore: ReturnType<typeof useWorldMapStore>,
  key: string,
): Promise<TestHexCoordinates> {
  if (import.meta.env.VITE_E2E_HOOKS !== 'true') throw new Error('Test hooks are off');
  const map = worldStore.map as HexMapModel | null;
  if (!map || !worldStore.currentMapId) throw new Error('No map');
  await ensurePresence({
    locationKey: worldStore.currentLocationKey,
    mapId: worldStore.currentMapId,
  });
  const placed = await apiClient.post<{
    coordinates: TestHexCoordinates;
    tileDiffs: TileDiff[];
  }>(
    '/player/dev/world-fixture',
    { kind: 'place-hexobject', key },
    { headers: { 'X-Player-Session': inventorySession.sessionToken ?? '' } },
  );
  for (const coordinates of applyTileDiffs(map, placed.tileDiffs, Date.now())) {
    worldStore.markTileDirty(coordinates);
  }
  worldStore.cacheServedWorld();
  return placed.coordinates;
}

function isConstructionLocked(at: TestHexCoordinates): boolean {
  const object = useWorldMapStore().getTileAt(at)?.hexobject;
  return object?.groupType === EHexobjectGroup.CONSTRUCTION && !!object.construction.isLocked;
}

export interface CreateTestApiOptions {
  getCamera(): BoardCamera;
  getCanvasSize(): PaneSize;
  isBoardReady(): boolean;
}

/**
 * Builds the `window.__HEXOFLAT_TEST__` implementation out of the app's own
 * sources of truth: the engine's hex math, the world-map store and the
 * inventory store. Nothing here re-derives geometry — that duplication is
 * exactly what this API exists to delete from the e2e package.
 *
 * Only ever reached from a build with VITE_E2E_HOOKS=true (see test-hooks.ts).
 */
export function createTestApi(options: CreateTestApiOptions): HexoflatTestApi {
  const worldStore = useWorldMapStore();
  const heroStore = useHeroStore();
  const heroInventoryStore = useHeroInventoryStore();
  const heroToolStore = useHeroToolStore();
  const portal = usePortal();

  function findTile(coordinates: TestHexCoordinates) {
    return worldStore.map?.tiles.find(
      (tile) =>
        tile.coordinates.columnIndex === coordinates.columnIndex &&
        tile.coordinates.rowIndex === coordinates.rowIndex,
    );
  }

  return {
    ...harvestTestApi,
    getKnowledge() {
      const state = heroStore.knowledge;
      if (!state) return null;
      const session = state.session;
      const question = session?.question;
      return {
        current: state.current,
        capacity: state.capacity,
        status: session?.status ?? null,
        index: session?.index ?? 0,
        options: question?.options ?? [],
        answer: question?.answer ?? null,
        lastAward: session?.lastAward ?? 0,
      };
    },
    async prepareKnowledgeWorld(current: number, locationKey = 'silesia') {
      if (import.meta.env.VITE_E2E_HOOKS !== 'true') return;
      if (
        !heroStore.knowledge ||
        !Number.isInteger(current) ||
        current < 0 ||
        current > KNOWLEDGE_RULES.capacity
      )
        throw new Error('Invalid fixture');
      const state = { ...heroStore.knowledge, current, session: null };
      pushKnowledgeFixture(state);
      heroStore.loadKnowledge();
      await relocateHero(locationKey);
    },
    setWill(current: number) {
      if (import.meta.env.VITE_E2E_HOOKS !== 'true') return;
      if (!heroStore.knowledge || !Number.isInteger(current) || current < 0)
        throw new Error('Invalid fixture');
      pushKnowledgeFixture({ ...heroStore.knowledge, current });
      heroStore.loadKnowledge();
    },
    setSkillRank(skillId: string, rank: number) {
      if (import.meta.env.VITE_E2E_HOOKS !== 'true') return;
      const parsed = skillIdSchema.safeParse(skillId);
      if (!heroStore.knowledge || !parsed.success || !Number.isInteger(rank) || rank < 0)
        throw new Error('Invalid fixture');
      const skills = { ...heroStore.knowledge.skills, [parsed.data]: rank };
      pushKnowledgeFixture({ ...heroStore.knowledge, skills });
      heroStore.loadKnowledge();
    },
    getWalkRoute(to: TestHexCoordinates, options?: WalkRouteOptions): TestHexCoordinates[] | null {
      const from = heroStore.heroCoordinates;
      const map = worldStore.map;
      if (!from || !map) return null;
      return walkRoute(map, from, to, options);
    },
    isSquadAt(coordinates: TestHexCoordinates): boolean {
      const tile = worldStore.map?.tiles.find(
        (candidate) => coordinateKey(candidate.coordinates) === coordinateKey(coordinates),
      );
      return asSquad(tile?.hexobject) !== null;
    },
    getWillSlotKey() {
      return WILL_SLOT_KEY;
    },
    getKnowledgeRules() {
      return { startingWill: KNOWLEDGE_RULES.startingWill, capacity: KNOWLEDGE_RULES.capacity };
    },
    isBoardReady(): boolean {
      return options.isBoardReady();
    },

    getTileFraction(coordinates: TestHexCoordinates): TestTileFraction {
      const canvas = options.getCanvasSize();

      if (!canvas.width || !canvas.height) {
        throw new Error(
          'getTileFraction() called before the board had a real size — wait for isBoardReady().',
        );
      }

      const center = worldToScreen(options.getCamera(), tileWorldCenter(coordinates));

      return { fx: center.x / canvas.width, fy: center.y / canvas.height };
    },

    getNeighbors(coordinates: TestHexCoordinates): TestHexCoordinates[] {
      return getHexNeighbors(coordinates);
    },

    countExistingNeighbours(coordinates: TestHexCoordinates): number {
      return getHexNeighbors(coordinates).filter((neighbour) => !!findTile(neighbour)).length;
    },

    getDistance(from: TestHexCoordinates, to: TestHexCoordinates): number {
      return hexDistance(from, to);
    },

    getTileHexobjectKey(coordinates: TestHexCoordinates): string | null {
      return findTile(coordinates)?.hexobject?.hexobjectKey ?? null;
    },

    getExitTile(side): TestHexCoordinates | null {
      const exit = worldStore.map?.tiles.find((tile) => tile.exit === side);
      return exit
        ? { columnIndex: exit.coordinates.columnIndex, rowIndex: exit.coordinates.rowIndex }
        : null;
    },

    getImpassableTerrain(): TestTerrainHex[] {
      return (worldStore.map?.tiles ?? [])
        .filter((tile) => !isTerrainPassable(tile.terrain))
        .map((tile) => ({
          hex: { columnIndex: tile.coordinates.columnIndex, rowIndex: tile.coordinates.rowIndex },
          terrain: tile.terrain,
        }));
    },

    isTileImpassableTerrain(coordinates: TestHexCoordinates): boolean {
      const tile = findTile(coordinates);
      return !!tile && !isTerrainPassable(tile.terrain);
    },

    getHeroHealth(): TestHeroHealth {
      return {
        current: heroStore.hero.currentHealth ?? 0,
        max: heroStore.hero.getEffectiveMaxHealth(),
      };
    },

    getInventoryItemKeys(): string[] {
      return heroInventoryStore.items.map((item) => item.key);
    },

    getInventoryItemIdByKey(key: string): string | null {
      return heroInventoryStore.items.find((item) => item.key === key)?.id ?? null;
    },

    getInventoryItemIdByTokenId(tokenId: string): string | null {
      return heroInventoryStore.items.find((item) => item.token?.id === tokenId)?.id ?? null;
    },

    getGridSize(): TestGridSize {
      const map = worldStore.map;
      return { width: map?.width ?? 0, height: map?.height ?? 0 };
    },

    isToolUsed(): boolean {
      return heroToolStore.isDragging;
    },

    getToolHoverCoordinates(): TestHexCoordinates | null {
      const hover = heroToolStore.hover;
      return hover ? { columnIndex: hover.columnIndex, rowIndex: hover.rowIndex } : null;
    },

    getCurrentLocationKey(): string {
      return worldStore.currentLocationKey;
    },

    findTilesWithKey(key: string): TestHexCoordinates[] {
      return (worldStore.map?.tiles ?? [])
        .filter((tile) => tile.hexobject?.hexobjectKey === key)
        .map((tile) => ({
          columnIndex: tile.coordinates.columnIndex,
          rowIndex: tile.coordinates.rowIndex,
        }));
    },

    isConstructionLocked,

    findTilesWithKeyIn,
    getRenderStats: renderStats,

    getInventoryItemAmount(key: string): number {
      return heroInventoryStore.countItem(key as THexobjectKey);
    },

    ...inventoryTestApi,
    ...fogTestApi,
    ...tokenRouteTestApi,
    ...delveTestApi,
    ...heroMotionTestApi,
    ...eventsTestApi,
    ...stashTestApi,
    ...shopTestApi,
    ...lootTestApi,
    ...questTestApi,
    async setHeroHealth(current: number): Promise<void> {
      if (import.meta.env.VITE_E2E_HOOKS !== 'true') return;
      if (!Number.isFinite(current) || current < 0) throw new Error('Invalid fixture');
      heroStore.hero.setHealth(current);
      heroStore.hero.adjustHealthOnStatChange();
      await pushHealthFixture(current);
    },
    placeHexobjectNextToHero: (key: string) => placeHexobjectOnServer(worldStore, key),
    ...battleTestHooks(),

    previewPortalOpening(coordinates: TestHexCoordinates): TestPortalPreview {
      const preview = portal.previewOpen(coordinates);
      return preview.ok
        ? { ok: true, oneWay: preview.oneWay, reason: null }
        : { ok: false, oneWay: false, reason: preview.reason };
    },
  };
}
