import { tokenIdOn } from '@hexoflat/engine/world/token-commands';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { createApp, defineComponent } from 'vue';
import { createServerWorld } from '@hexoflat/engine/world/hero-presence-test-setup';
import type HexMapModel from '@hexoflat/engine/map/models/hex-map-model';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import { getHexNeighbors } from '@hexoflat/engine/utils/hex-utils';
import { sendWorldCommand } from '@/services/inventory/inventory-sync';
import { usePresenceRoute } from '@/composables/use-presence-route';
import { cachedServerWorld } from '@/services/player/world-sync';
import { apiClient } from '@/api/client';
import {
  fakeEnsureWorld,
  fakeStoreWorld,
  fakeStoredWorldOf,
  sentCommands,
} from '@/test-support/fake-player-server';
import { holdServedWorld, fakeStandIn, seedFakeSession } from '@/test-support/fake-session';
import { useHeroStore } from './hero-store';
import { useWorldMapStore } from './world-map-store';
import { NO_GEAR } from '@hexoflat/engine/world/hero-sight-test-setup';
import { testGame } from '@hexoflat/engine/world/game-boards-test-setup';
import { isExplored } from '@hexoflat/engine/world/exploration-test-setup';

vi.mock('@/services/player/player-socket', async () =>
  (await import('@/test-support/fake-player-server')).fakePlayerSocketModule(),
);
vi.mock('@/services/world/location-navigator', () => ({
  navigateToLocation: vi.fn(),
  isViewingOtherWorldLocation: vi.fn(() => false),
  isViewingWorldLocation: vi.fn(() => true),
  routeToLocation: vi.fn(async () => {}),
  replaceLocationRoute: vi.fn(async () => {}),
}));

const HERO = 'hero-1';

const tileOf = (map: HexMapModel, at: IHexCoordinates) =>
  map.cells.find(
    (tile) =>
      tile.coordinates.columnIndex === at.columnIndex && tile.coordinates.rowIndex === at.rowIndex,
  );

function walkableNeighbour(map: HexMapModel, from: IHexCoordinates): IHexCoordinates {
  return getHexNeighbors(from).find((hex) => {
    const tile = tileOf(map, hex);
    return (
      !!tile &&
      isExplored(map, tile.coordinates) &&
      !tokenIdOn(map, tile) &&
      tile.cellType === 'ground'
    );
  })!;
}

function inSilesia() {
  setActivePinia(createPinia());
  const hero = useHeroStore();
  hero.hero.id = HERO;
  seedFakeSession(HERO);
  hero.loadKnowledge();
  holdServedWorld(
    createServerWorld('silesia', 'silesia-map', 'expedition-seed', HERO, NO_GEAR, testGame()),
  );
  fakeStandIn('silesia');
  const world = useWorldMapStore();
  world.goToLocation('silesia');
  return { hero, world, map: fakeStoredWorldOf('silesia')!.map };
}

function showRouteOf(locationKey: 'silesia') {
  const app = createApp(
    defineComponent({
      setup() {
        usePresenceRoute(() => locationKey);
        return () => null;
      },
    }),
  );
  app.mount(document.createElement('div'));
  return app;
}

function ensureRequests(): string[] {
  return vi
    .mocked(apiClient.post)
    .mock.calls.filter(([path]) => path === '/player/world/ensure')
    .map(([, body]) => (body as { locationKey: string }).locationKey);
}

function holdHeroInCave(): string {
  fakeEnsureWorld('cave');
  fakeStandIn('cave');
  return fakeStoredWorldOf('cave')!.map.id;
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

describe('recovering the map the server holds (MAPFIX-6)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.stubGlobal('navigator', { locks: { request: (_key: string, run: () => unknown) => run() } });
  });

  it('REQ-1: a refetched document of another location never lands under the shown key; the store swaps to it', async () => {
    const { world } = inSilesia();
    const silesiaBefore = cachedServerWorld('silesia');
    const caveId = holdHeroInCave();

    await world.refetchWorld();

    expect(cachedServerWorld('silesia')).toBe(silesiaBefore);
    expect(cachedServerWorld('cave')).toMatchObject({ boardId: caveId });
    expect(world.currentLocationKey).toBe('cave');
    expect(world.currentMapId).toBe(caveId);
    expect(world.worldLoadFailed).toBe(false);
  });

  it('REQ-2: a step refused with HERO_ELSEWHERE is not sent; one reload of the held location follows', async () => {
    const { world, map } = inSilesia();
    const view = showRouteOf('silesia');
    const caveId = holdHeroInCave();
    sentCommands.length = 0;
    vi.mocked(apiClient.post).mockClear();

    expect(
      await world.stepOnServer(walkableNeighbour(map, useWorldMapStore().heroCell!)),
    ).toMatchObject({
      ok: false,
    });
    await vi.waitFor(() => expect(world.currentMapId).toBe(caveId));
    await settle();

    expect(sentCommands.map((sent) => sent.command.type)).toEqual(['WORLD_ENTER']);
    expect(ensureRequests()).toEqual(['cave']);
    expect(world.currentLocationKey).toBe('cave');
    view.unmount();
  });

  it('REQ-3: two MAP_MISMATCH refusals in a row make one recovery request and no error screen', async () => {
    const { world } = inSilesia();
    const view = showRouteOf('silesia');
    fakeStoreWorld(
      createServerWorld('silesia', 'silesia-remade', 'remade-seed', HERO, NO_GEAR, testGame()),
    );
    fakeStandIn('silesia');
    const post = vi.mocked(apiClient.post).getMockImplementation()!;
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    vi.mocked(apiClient.post).mockImplementation(async (path, body) => {
      await gate;
      return post(path, body);
    });
    vi.mocked(apiClient.post).mockClear();

    const stale = { expectedMapId: 'silesia-map', target: { columnIndex: 0, rowIndex: 0 } };
    const answers = await Promise.all([
      sendWorldCommand('WORLD_MOVE_TO', stale),
      sendWorldCommand('WORLD_MOVE_TO', stale),
    ]);
    release();
    await vi.waitFor(() => expect(world.currentMapId).toBe('silesia-remade'));
    await settle();

    expect(answers.map((answer) => answer.code)).toEqual(['MAP_MISMATCH', 'MAP_MISMATCH']);
    expect(ensureRequests()).toEqual(['silesia']);
    expect(world.worldLoadFailed).toBe(false);
    view.unmount();
  });
});
