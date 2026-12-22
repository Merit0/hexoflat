import { CONTENT_VERSION } from '@hexoflat/engine/content/content-version';
import { DEFAULT_DROP_CONTEXT } from '@hexoflat/engine/tokens/drop-context';
import { useWorldMapStore } from '@/stores/world-map-store';
import type { KnowledgeState } from '@hexoflat/engine/knowledge/state';
import type { Presence } from '@hexoflat/engine';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import { setAuthToken } from '@/api/auth-token';
import { inventorySession, resetInventorySession } from '@/services/inventory/inventory-session';
import { applyProgress, bindPlayerReach } from '@/services/inventory/inventory-sync';
import { vi } from 'vitest';
import { apiClient } from '@/api/client';
import HexMapModel from '@hexoflat/engine/map/models/hex-map-model';
import { type ServerWorld } from '@hexoflat/engine/world/server-world';
import { LOCATION_KEYS, type LocationKey } from '@hexoflat/engine/registry/location-key';
import {
  cacheServerWorld,
  rememberServerWorld,
  resetWorldSync,
} from '@/services/player/world-sync';
import {
  parseBoardSnapshot,
  reachTreeOf,
  type BoardSnapshot,
} from '@/services/world/board-snapshot';
import {
  fakeClientWorld,
  fakeCurrentWorld,
  fakeEnsureWorld,
  fakeInventoryRow,
  fakePlaceHero,
  fakeRelocate,
  fakeStoreWorld,
  fakeStoredWorldOf,
  resetFakePlayerServer,
  snapshot,
} from './fake-player-server';
import { fakeTraderFixture } from './fake-trader-fixture';
import { clientWorld } from './fake-world-builders';
import { boardOwnerOf } from '@hexoflat/engine/world/board-owner';
import { testTokens } from '@hexoflat/engine/world/game-boards-test-setup';
import { boardFromJson } from '@hexoflat/engine/world/game-boards';
import { revealForHero } from '@hexoflat/engine/world/hero-sight-reveal';

export function fakeWorldSnapshot() {
  const current = fakeCurrentWorld();
  return {
    ...(current ? fakeClientWorld(current) : {}),
    serverNowMs: Date.now(),
  };
}

export function seedFakeSession(
  heroId: string,
  start: { will?: number; skills?: KnowledgeState['skills']; presence?: Presence } = {},
): void {
  resetFakePlayerServer(heroId, (progress) => {
    if (start.will !== undefined) progress.knowledge.current = start.will;
    if (start.skills) progress.knowledge.skills = start.skills;
    if (start.presence) progress.presence = start.presence;
  });
  setAuthToken('token');
  resetWorldSync();
  vi.spyOn(apiClient, 'get').mockImplementation(() =>
    Promise.resolve(fakeWorldSnapshot() as never),
  );
  vi.spyOn(apiClient, 'post').mockImplementation((path: string, body?: unknown) =>
    Promise.resolve(
      (path === '/player/world/ensure'
        ? fakeEnsureWorld((body as { locationKey: string }).locationKey)
        : path === '/player/dev/trader-fixture'
          ? fakeTraderFixture(body)
          : {}) as never,
    ),
  );
  for (const locationKey of LOCATION_KEYS) rememberServerWorld(fakeBoardSnapshot(locationKey));
  resetInventorySession();
  inventorySession.heroId = heroId;
  inventorySession.status = 'live';
  bindPlayerReach((update) => useWorldMapStore().applyBoardProjection(update));
  const { aggregates } = snapshot();
  applyProgress(aggregates.progress);
  inventorySession.claimedRewards = ['camp-first-chest'];
}

export function fakeBoardSnapshot(locationKey: LocationKey): BoardSnapshot {
  return parseBoardSnapshot(fakeEnsureWorld(locationKey));
}

export function holdServedWorld(served: ServerWorld): void {
  fakeStoreWorld(served);
  cacheServerWorld(clientWorld(served));
}

export function holdLocalWorld(held: {
  locationKey: ServerWorld['locationKey'];
  mapId: string;
  map: HexMapModel;
  heroCoordinates: ServerWorld['heroCoordinates'];
}): void {
  const stored = fakeStoredWorldOf(held.locationKey);
  if (!stored) throw new Error(`Missing fake world ${held.locationKey}`);
  fakeStoreWorld({
    ...stored,
    mapId: held.mapId,
    owner: boardOwnerOf(null, held.locationKey),
    map: boardFromJson(
      held.map.toJSON(),
      { id: held.mapId, mapId: held.map.mapId },
      { keepUseActions: true, tokens: testTokens() },
    ),
    descriptor: null,
    heroCoordinates: held.heroCoordinates ? { ...held.heroCoordinates } : null,
    engagement: null,
  });
}

export function fakeStandIn(locationKey: string): void {
  fakeRelocate(locationKey);
  applyProgress(snapshot().aggregates.progress);
}

export function fakeStandAt(locationKey: LocationKey, at: IHexCoordinates): void {
  fakeRelocate(locationKey);
  fakePlaceHero(at);
  const world = fakeStoredWorldOf(locationKey);
  if (!world) throw new Error(`Missing fake world ${locationKey}`);
  revealForHero(world, at, fakeInventoryRow().state, 'arrival');
  rememberServerWorld(fakeBoardSnapshot(locationKey));
  applyProgress(snapshot().aggregates.progress);
}

export function showFakeHeroAt(at: IHexCoordinates): void {
  const world = useWorldMapStore();
  const board =
    world.snapshot ??
    parseBoardSnapshot({
      boardId: world.currentMapId ?? 'position-fixture',
      contentVersion: CONTENT_VERSION,
      locationKey: world.currentLocationKey,
      descriptor: null,
      dropContext: DEFAULT_DROP_CONTEXT,
      cells: [],
      reach: [],
      engagement: null,
      heroCoordinates: at,
    });
  world.swapMap({
    kind: 'updated',
    served: { ...board, heroCoordinates: at, reach: reachTreeOf([]) },
  });
}
