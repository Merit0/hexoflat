import { heroCellOn } from '@/services/world/board-snapshot';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { createApp, defineComponent, onMounted, type App } from 'vue';
import { coordinateKey } from '@hexoflat/engine/utils/hex-utils';
import type { LocationKey } from '@hexoflat/engine/registry/location-key';
import { apiClient } from '@/api/client';
import { evictStaleServerWorld } from '@/services/player/world-sync';
import { reportMapMismatch } from '@/services/world/presence-location';
import { fakeConnector } from '@/test-support/fake-player-server';
import { readCachedWorld } from '@/services/world/served-world';
import { fakeStandAt, fakeStandIn, seedFakeSession } from '@/test-support/fake-session';
import { usePresenceRoute } from '@/composables/use-presence-route';
import type { MapSwap } from './active-map-swap';
import { useHeroStore } from './hero-store';
import { useWorldMapStore } from './world-map-store';

const fakeRouter = vi.hoisted(() => ({
  current: null as { value: { name: string; params: { locationKey?: string } } } | null,
  log: [] as string[],
}));

vi.mock('@/router/app-router', async () => {
  const { shallowRef } = await import('vue');
  fakeRouter.current = shallowRef({ name: 'world', params: {} });
  const go = (to: { name: string; params?: { locationKey?: string } }) => {
    fakeRouter.current!.value = { name: to.name, params: { ...to.params } };
    fakeRouter.log.push(to.params?.locationKey ? `${to.name}:${to.params.locationKey}` : to.name);
    return Promise.resolve();
  };
  const router = { currentRoute: fakeRouter.current, push: go, replace: go };
  return { appRouter: () => router };
});
vi.mock('@/services/player/player-socket', async () =>
  (await import('@/test-support/fake-player-server')).fakePlayerSocketModule(),
);
const HERO = 'hero-scene-swap';
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

interface SwapRecord {
  kind: MapSwap['kind'];
  locationKey: LocationKey | null;
  hero: string | null;
}

function routeKey(): LocationKey | undefined {
  const route = fakeRouter.current!.value;
  return route.name === 'world' ? (route.params.locationKey as LocationKey) : undefined;
}

function recordSwaps(world: ReturnType<typeof useWorldMapStore>): SwapRecord[] {
  const swaps: SwapRecord[] = [];
  const swapMap = world.swapMap.bind(world);
  world.swapMap = (swap: MapSwap) => {
    const served = swap.kind === 'served' || swap.kind === 'refetched' ? swap.served : null;
    const at = heroCellOn(served);
    swaps.push({
      kind: swap.kind,
      locationKey: served?.locationKey ?? null,
      hero: at && coordinateKey(at),
    });
    swapMap(swap);
  };
  return swaps;
}

function mapRequests() {
  const gets = vi.mocked(apiClient.get).mock.calls.filter(([path]) => path === '/player/world');
  const posts = vi
    .mocked(apiClient.post)
    .mock.calls.filter(([path]) => path === '/player/world/ensure');
  return gets.length + posts.length;
}

let app: App | null = null;

function mountScene(world: ReturnType<typeof useWorldMapStore>) {
  app = createApp(
    defineComponent({
      setup() {
        usePresenceRoute(routeKey);
        onMounted(() => world.bootstrapWorld());
        return () => null;
      },
    }),
  );
  app.mount(document.createElement('div'));
}

function start() {
  setActivePinia(createPinia());
  const hero = useHeroStore();
  hero.hero.id = HERO;
  seedFakeSession(HERO, { will: 20, skills: { a_crest: 1, a_teleport: 6 } });
  hero.loadKnowledge();
  return { hero, world: useWorldMapStore() };
}

beforeEach(() => {
  fakeRouter.log.length = 0;
  vi.stubGlobal('navigator', { locks: { request: (_key: string, run: () => unknown) => run() } });
});

afterEach(() => {
  app?.unmount();
  app = null;
});

function inScene(locationKey: LocationKey) {
  const { hero, world } = start();
  fakeStandIn(locationKey);
  fakeRouter.current!.value = { name: 'world', params: { locationKey } };
  mountScene(world);
  fakeRouter.log.length = 0;
  return { hero, world, swaps: recordSwaps(world) };
}

describe('REQ-7: other ways to change the map still swap it once', () => {
  it('REQ-7 board crossing swaps the active board once', async () => {
    const { world, swaps } = inScene('silesia');
    const { target, from } = fakeConnector('silesia', 'N');
    fakeStandAt('silesia', from);
    world.goToLocation('silesia');
    swaps.length = 0;

    expect(await world.stepOnServer(target)).toMatchObject({ ok: true, moved: true });
    await settle();

    expect(fakeRouter.log).toEqual(['world:silesia-north']);
    expect(swaps.map((swap) => swap.locationKey)).toEqual(['silesia-north']);
  });

  it('reload after MAP_MISMATCH', async () => {
    const { swaps } = inScene('silesia');

    reportMapMismatch();
    await settle();

    expect(fakeRouter.log).toEqual([]);
    expect(swaps.map((swap) => swap.locationKey)).toEqual(['silesia']);
  });

  it('deep link to another location', async () => {
    const { world } = start();
    fakeStandIn('silesia');
    fakeRouter.current!.value = { name: 'world', params: { locationKey: 'cave' } };
    const swaps = recordSwaps(world);

    mountScene(world);
    await settle();

    expect(fakeRouter.log).toEqual(['world:silesia']);
    expect(swaps.map((swap) => swap.locationKey)).toEqual(['silesia']);
  });
});

describe('REQ-8: an evicted map is asked for once', () => {
  it('two loads of one location share one server request and show the same map', async () => {
    const { world } = start();
    fakeStandIn('camping');
    world.goToLocation('camping');
    const silesia = readCachedWorld('silesia')!;
    evictStaleServerWorld('silesia', silesia.boardId);
    fakeStandIn('silesia');
    const before = mapRequests();
    const swaps = recordSwaps(world);

    const first = world.reloadLocationMap('silesia').then(() => world.snapshot);
    const second = world.reloadLocationMap('silesia').then(() => world.snapshot);
    const [firstMap, secondMap] = await Promise.all([first, second]);

    expect(mapRequests() - before).toBe(1);
    expect(firstMap).not.toBeNull();
    expect(firstMap).toBe(secondMap);
    expect(world.currentMapId).toBe(silesia.boardId);
    expect(swaps.map((swap) => swap.locationKey)).toEqual(['silesia']);
  });
});
