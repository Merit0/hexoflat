import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import type { HeroProfile } from '@hexoflat/engine/abstraction/hero-abstraction';
import { EDimension } from '@hexoflat/engine/dimensions/dimensions';
import { apiClient } from '@/api/client';
import { coordinateKey } from '@hexoflat/engine/utils/hex-utils';
import { ensurePresence } from '@/services/inventory/inventory-sync';
import { fakePlaceHero, fakePresence, fakeStoredWorldOf } from '@/test-support/fake-player-server';
import { fakeWorldSnapshot } from '@/test-support/fake-battle-fixtures';
import { fakeStandIn, seedFakeSession } from '@/test-support/fake-session';
import { crossExitIfStanding } from '@/composables/use-board-crossing';
import { usePortal } from '@/composables/use-portal';
import { HEXOBJECT_KEYS } from '@hexoflat/engine/registry/hexobjects-registry';
import { getHexNeighbors } from '@hexoflat/engine/utils/hex-utils';
import { useHeroInventoryStore } from './hero-inventory-store';
import { useHeroStore } from './hero-store';
import { useWorldMapStore } from './world-map-store';

vi.mock('@/services/player/player-socket', async () =>
  (await import('@/test-support/fake-player-server')).fakePlayerSocketModule(),
);
const { fetchHeroMock } = vi.hoisted(() => ({ fetchHeroMock: vi.fn() }));

vi.mock('@/api/Requests', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/api/Requests')>()),
  fetchHero: fetchHeroMock,
}));
vi.mock('@/services/world/location-navigator', () => ({
  navigateToLocation: vi.fn(),
  isViewingOtherWorldLocation: vi.fn(() => false),
  routeToLocation: vi.fn(async () => {}),
  replaceLocationRoute: vi.fn(async () => {}),
}));

function seedStandingIn(locationKey: 'silesia' | 'cave') {
  seedFakeSession('hero-pos');
  fakeStandIn(locationKey);
  const world = fakeStoredWorldOf(locationKey)!;
  return { mapId: world.mapId, projected: { ...world.heroCoordinates! } };
}

afterEach(() => {
  useHeroStore().resetHero();
});

describe('where the hero stands after a map load', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  it('MAPFIX-1 REQ-1: equals the server projection', () => {
    const { mapId, projected } = seedStandingIn('cave');
    const hero = useHeroStore();
    expect(hero.heroCoordinates).toBeNull();

    useWorldMapStore().bootstrapWorld();

    expect(useWorldMapStore().currentMapId).toBe(mapId);
    expect(hero.heroCoordinates).toEqual(projected);
  });
});

describe('where the hero stands after an arrival', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    seedFakeSession('hero-pos');
    fakeStandIn('silesia');
    useWorldMapStore().loadLocationMap('silesia');
  });

  it('MAPFIX-1 REQ-2: equals the server projection after crossing a board edge', async () => {
    const world = useWorldMapStore();
    const hero = useHeroStore();
    const exit = world.map!.tiles.find((tile) => tile.exit === 'N')!;
    await ensurePresence({ locationKey: 'silesia', mapId: world.currentMapId! });
    fakePlaceHero(exit.coordinates);
    hero.heroCoordinates = { ...exit.coordinates };

    expect(await crossExitIfStanding()).toBe(true);

    expect(world.currentLocationKey).toBe('silesia-north');
    expect(fakePresence()?.locationKey).toBe('silesia-north');
    expect(hero.heroCoordinates).toEqual(fakePresence()?.coordinates);
  });

  it('MAPFIX-1 REQ-2: equals the server projection after stepping through a portal', async () => {
    vi.stubGlobal('navigator', { locks: { request: (_key: string, run: () => unknown) => run() } });
    seedFakeSession('hero-pos', { will: 20, skills: { a_crest: 1, a_teleport: 6 } });
    const hero = useHeroStore();
    const world = useWorldMapStore();
    hero.hero.id = 'hero-pos';
    hero.loadKnowledge();
    const inventory = useHeroInventoryStore();
    inventory.hydrate();
    inventory.putToInventory(HEXOBJECT_KEYS.RETURN_SCROLL, 1);
    fakeStandIn('silesia');
    world.goToLocation('silesia');
    const target = getHexNeighbors(hero.heroCoordinates!).find((at) => {
      const tile = world.map!.tiles.find((t) => coordinateKey(t.coordinates) === coordinateKey(at));
      return tile?.terrain === 'ground' && !tile.hexobject && !tile.exit;
    })!;
    const portal = usePortal();
    expect((await portal.openPortal(target)).ok).toBe(true);

    expect((await portal.enterPortal()).ok).toBe(true);

    expect(world.currentLocationKey).toBe('camping');
    expect(fakePresence()?.locationKey).toBe('camping');
    expect(hero.heroCoordinates).toEqual(fakePresence()?.coordinates);
  });
});

const FAKE_HERO: HeroProfile = {
  id: 'hero-pos',
  name: 'Hero',
  origin: EDimension.NOWHERE,
  createdAt: '2026-11-30T00:00:00.000Z',
};

describe('where the hero stands right after login', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    fetchHeroMock.mockReset();
  });

  it('REQ-5: has no board position between getHero and the world projection, then stands where the server says', async () => {
    const { mapId, projected } = seedStandingIn('cave');
    vi.spyOn(apiClient, 'get').mockImplementation((path: string) =>
      Promise.resolve(
        (path === '/expeditions/current'
          ? { expeditionId: 'exp-pos', blobs: {} }
          : path === '/player/quest'
            ? { quest: null }
            : fakeWorldSnapshot()) as never,
      ),
    );
    fetchHeroMock.mockResolvedValue(FAKE_HERO);
    const hero = useHeroStore();
    const world = useWorldMapStore();

    expect(await hero.getHero()).toBe(true);

    expect(world.currentMapId).toBeNull();
    expect(hero.heroCoordinates).toBeNull();

    world.bootstrapWorld();

    expect(world.currentMapId).toBe(mapId);
    expect(hero.heroCoordinates).toEqual(projected);
  });
});
