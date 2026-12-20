import { reachTreeOf } from '@/services/world/board-snapshot';
import { tokenIdOn } from '@hexoflat/engine/world/token-commands';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import type HexMapModel from '@hexoflat/engine/map/models/hex-map-model';
import { coordinateKey, getHexNeighbors } from '@hexoflat/engine/utils/hex-utils';
import * as seededRandom from '@hexoflat/engine/utils/random-seeded';
import { HEXOBJECT_KEYS } from '@hexoflat/engine/registry/hexobjects-registry';
import type { LocationKey } from '@hexoflat/engine/registry/location-key';
import type { QuestProjection } from '@hexoflat/engine/quests/projection';
import type { WorldCommandResult } from '@/services/inventory/inventory-sync';
import { forgetServerWorld } from '@/services/player/world-sync';
import { readCachedWorld } from '@/services/world/served-world';
import { returnFromQuest } from '@/services/quests/quest-run-commands';
import { applyQuestRun, resetQuestRun } from '@/services/quests/quest-run-projection';
import {
  fakeEnsureWorld,
  fakePlaceHero,
  fakePresence,
  fakeStoredWorldOf,
} from '@/test-support/fake-player-server';
import { fakeStandAt, fakeStandIn, seedFakeSession } from '@/test-support/fake-session';
import { fakeConnector } from '@/test-support/fake-player-server';
import { usePortal } from '@/composables/use-portal';
import { useQuestRunActions } from '@/composables/use-quest-run-actions';
import { useBattleStore } from './battle-store';
import { useHeroInventoryStore } from './hero-inventory-store';
import { useHeroStore } from './hero-store';
import { useWorldMapStore } from './world-map-store';

vi.mock('@/services/player/player-socket', async () =>
  (await import('@/test-support/fake-player-server')).fakePlayerSocketModule(),
);
vi.mock('@/services/world/location-navigator', () => ({
  navigateToLocation: vi.fn(),
  isViewingOtherWorldLocation: vi.fn(() => false),
  isViewingWorldLocation: vi.fn(() => false),
  routeToLocation: vi.fn(async () => {}),
  replaceLocationRoute: vi.fn(async () => {}),
}));
vi.mock('@/services/quests/quest-run-commands', () => ({
  giveUpQuest: vi.fn(),
  pauseQuest: vi.fn(),
  openQuestChest: vi.fn(),
  pickUpQuestLoot: vi.fn(),
  returnFromQuest: vi.fn(),
  startSeekerQuest: vi.fn(),
  stepQuest: vi.fn(),
  stepQuestBack: vi.fn(),
}));

const HERO = 'hero-swap';

function storeState() {
  const world = useWorldMapStore();
  const hero = useHeroStore();
  const snapshot = world.snapshot;
  const cached = readCachedWorld(world.currentLocationKey);
  const served = fakeStoredWorldOf(world.currentLocationKey);
  return {
    locationKey: world.currentLocationKey,
    mapIsServed: world.currentMapId !== null && world.currentMapId === served?.mapId,
    mapId: world.currentMapId === null ? null : 'set',
    failed: world.worldLoadFailed,
    descriptor: world.descriptor?.kind ?? null,
    tiles: snapshot?.cells.length ?? 0,
    revealed: snapshot?.cells.filter((cell) => cell.kind === 'revealed').length ?? 0,
    hero: hero.heroCoordinates,
    nav: {
      locationKey: hero.nav.locationKey,
      mapIsCurrent: hero.nav.locationMapId === world.currentMapId,
    },
    dirtyTick: world.dirtyTick,
    battle: useBattleStore().engagement !== null,
    cache: cached
      ? {
          sameMap: cached.boardId === world.currentMapId,
          sameHero:
            coordinateKey(cached.heroCoordinates ?? { columnIndex: -1, rowIndex: -1 }) ===
            coordinateKey(hero.heroCoordinates ?? { columnIndex: -1, rowIndex: -1 }),
          revealed: cached.cells.filter((cell) => cell.kind === 'revealed').length,
        }
      : null,
  };
}

function start(will = 20) {
  setActivePinia(createPinia());
  const hero = useHeroStore();
  hero.hero.id = HERO;
  seedFakeSession(HERO, { will, skills: { a_crest: 1, a_teleport: 6 } });
  hero.loadKnowledge();
  return { hero, world: useWorldMapStore() };
}

function standIn(locationKey: LocationKey) {
  const { world, hero } = start();
  fakeStandIn(locationKey);
  world.goToLocation(locationKey);
  return { world, hero };
}

function freeNeighbour(map: HexMapModel, from: { columnIndex: number; rowIndex: number }) {
  return getHexNeighbors(from).find((at) => {
    const tile = map.tiles.find((t) => coordinateKey(t.coordinates) === coordinateKey(at));
    return tile?.terrain === 'ground' && !tokenIdOn(map, tile) && !tile.exit;
  })!;
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function prepareEachPath() {
  resetQuestRun();
  let uuid = 0;
  vi.spyOn(crypto, 'randomUUID').mockImplementation(
    () => `00000000-0000-4000-8000-${String((uuid += 1)).padStart(12, '0')}` as const,
  );
  vi.stubGlobal('navigator', { locks: { request: (_key: string, run: () => unknown) => run() } });
}

describe('REQ-1: loading and travelling end in the same store state', () => {
  beforeEach(prepareEachPath);

  it('REQ-SEED-1 loads a board without deriving an RNG stream', ({ onTestFinished }) => {
    const { world } = start();
    fakeStandIn('silesia');
    const deriveStream = vi.spyOn(seededRandom, 'deriveStream');
    onTestFinished(() => {
      deriveStream.mockRestore();
    });

    world.goToLocation('silesia');

    expect(deriveStream).not.toHaveBeenCalled();
  });

  it('bootstrap', () => {
    const { world } = start();
    fakeStandIn('silesia');

    world.bootstrapWorld();

    expect(storeState()).toMatchInlineSnapshot(`
      {
        "battle": false,
        "cache": {
          "revealed": 58,
          "sameHero": true,
          "sameMap": true,
        },
        "descriptor": "STATIC",
        "dirtyTick": 1,
        "failed": false,
        "hero": {
          "columnIndex": 8,
          "rowIndex": 1,
        },
        "locationKey": "silesia",
        "mapId": "set",
        "mapIsServed": true,
        "nav": {
          "locationKey": "silesia",
          "mapIsCurrent": true,
        },
        "revealed": 58,
        "tiles": 302,
      }
    `);
  });

  it('retry after a failed load', async () => {
    const { world } = start();
    fakeStandIn('silesia');
    forgetServerWorld('silesia');
    world.goToLocation('silesia');
    expect(storeState()).toMatchInlineSnapshot(`
      {
        "battle": false,
        "cache": null,
        "descriptor": null,
        "dirtyTick": 0,
        "failed": true,
        "hero": null,
        "locationKey": "silesia",
        "mapId": null,
        "mapIsServed": false,
        "nav": {
          "locationKey": "camping",
          "mapIsCurrent": true,
        },
        "revealed": 0,
        "tiles": 0,
      }
    `);

    await world.retryWorldLoad();

    expect(storeState()).toMatchInlineSnapshot(`
      {
        "battle": false,
        "cache": {
          "revealed": 58,
          "sameHero": true,
          "sameMap": true,
        },
        "descriptor": "STATIC",
        "dirtyTick": 1,
        "failed": false,
        "hero": {
          "columnIndex": 8,
          "rowIndex": 1,
        },
        "locationKey": "silesia",
        "mapId": "set",
        "mapIsServed": true,
        "nav": {
          "locationKey": "silesia",
          "mapIsCurrent": true,
        },
        "revealed": 58,
        "tiles": 302,
      }
    `);
  });

  it('REQ-1 travel across a board edge installs the destination snapshot', async () => {
    const { world } = start();
    const { target, from } = fakeConnector('silesia', 'N');
    fakeStandAt('silesia', from);
    world.goToLocation('silesia');

    expect(await world.stepOnServer(target)).toMatchObject({ ok: true, moved: true });

    expect(storeState()).toMatchInlineSnapshot(`
      {
        "battle": false,
        "cache": {
          "revealed": 70,
          "sameHero": true,
          "sameMap": true,
        },
        "descriptor": "STATIC",
        "dirtyTick": 2,
        "failed": false,
        "hero": {
          "columnIndex": 8,
          "rowIndex": 15,
        },
        "locationKey": "silesia-north",
        "mapId": "set",
        "mapIsServed": true,
        "nav": {
          "locationKey": "silesia-north",
          "mapIsCurrent": true,
        },
        "revealed": 70,
        "tiles": 306,
      }
    `);
  });

  it('portal', async () => {
    const { world, hero } = standIn('silesia');
    useHeroInventoryStore().hydrate();
    useHeroInventoryStore().putToInventory(HEXOBJECT_KEYS.RETURN_SCROLL, 1);
    const portal = usePortal();
    expect(
      (await portal.openPortal(freeNeighbour(world.map as HexMapModel, hero.heroCoordinates!))).ok,
    ).toBe(true);

    expect((await portal.enterPortal()).ok).toBe(true);

    expect(storeState()).toMatchInlineSnapshot(`
      {
        "battle": false,
        "cache": {
          "revealed": 61,
          "sameHero": true,
          "sameMap": true,
        },
        "descriptor": "STATIC",
        "dirtyTick": 3,
        "failed": false,
        "hero": {
          "columnIndex": 8,
          "rowIndex": 7,
        },
        "locationKey": "camping",
        "mapId": "set",
        "mapIsServed": true,
        "nav": {
          "locationKey": "camping",
          "mapIsCurrent": true,
        },
        "revealed": 61,
        "tiles": 61,
      }
    `);
  });
});

describe('REQ-1: returns, pushed maps, dev boards and logout end in the same store state', () => {
  beforeEach(prepareEachPath);

  it('quest run exit', async () => {
    standIn('silesia');
    applyQuestRun({ phase: 'collect' } as QuestProjection);
    vi.mocked(returnFromQuest).mockImplementation(() => {
      fakeStandIn('camping');
      resetQuestRun();
      return Promise.resolve({ ok: true });
    });

    expect(await useQuestRunActions().returnToCamp()).toBe(true);

    expect(storeState()).toMatchInlineSnapshot(`
      {
        "battle": false,
        "cache": {
          "revealed": 61,
          "sameHero": true,
          "sameMap": true,
        },
        "descriptor": "STATIC",
        "dirtyTick": 2,
        "failed": false,
        "hero": {
          "columnIndex": 5,
          "rowIndex": 8,
        },
        "locationKey": "camping",
        "mapId": "set",
        "mapIsServed": true,
        "nav": {
          "locationKey": "camping",
          "mapIsCurrent": true,
        },
        "revealed": 61,
        "tiles": 61,
      }
    `);
  });

  it('camp respawn', async () => {
    const { world } = standIn('silesia');
    fakeStandIn('camping');
    const camp = fakeEnsureWorld('camping');
    const result = {
      ok: true,
      revealed: [],
      events: [],
      effects: [],
      engagement: null,
      steps: [],
      serverNowMs: null,
      travel: { locationKey: 'camping', world: camp },
    } as unknown as WorldCommandResult;

    await world.respawnHeroAtCamping(result);

    expect(storeState()).toMatchInlineSnapshot(`
      {
        "battle": false,
        "cache": {
          "revealed": 61,
          "sameHero": true,
          "sameMap": true,
        },
        "descriptor": "STATIC",
        "dirtyTick": 2,
        "failed": false,
        "hero": {
          "columnIndex": 5,
          "rowIndex": 8,
        },
        "locationKey": "camping",
        "mapId": "set",
        "mapIsServed": true,
        "nav": {
          "locationKey": "camping",
          "mapIsCurrent": true,
        },
        "revealed": 61,
        "tiles": 61,
      }
    `);
  });

  it('a map the server pushes again after a replayed answer', async () => {
    const { world } = standIn('silesia');
    const moved = freeNeighbour(fakeStoredWorldOf('silesia')!.map, fakePresence()!.coordinates);
    fakePlaceHero(moved);

    world.applyWorldResult({
      ok: true,
      reach: reachTreeOf([]),
      replayed: true,
      hero: null,
      mapId: world.currentMapId!,
      revealed: [],
      events: [],
      effects: [],
      engagement: null,
      steps: [],
      serverNowMs: null,
    });
    await settle();

    expect(useHeroStore().heroCoordinates).toEqual(moved);
    expect(storeState()).toMatchInlineSnapshot(`
      {
        "battle": false,
        "cache": {
          "revealed": 58,
          "sameHero": true,
          "sameMap": true,
        },
        "descriptor": "STATIC",
        "dirtyTick": 2,
        "failed": false,
        "hero": {
          "columnIndex": 9,
          "rowIndex": 1,
        },
        "locationKey": "silesia",
        "mapId": "set",
        "mapIsServed": true,
        "nav": {
          "locationKey": "silesia",
          "mapIsCurrent": true,
        },
        "revealed": 58,
        "tiles": 302,
      }
    `);
  });

  it('logout clears every world', () => {
    const { world } = standIn('silesia');

    world.clearAllWorlds();

    expect(storeState()).toMatchInlineSnapshot(`
      {
        "battle": false,
        "cache": null,
        "descriptor": null,
        "dirtyTick": 1,
        "failed": false,
        "hero": null,
        "locationKey": "camping",
        "mapId": null,
        "mapIsServed": false,
        "nav": {
          "locationKey": "silesia",
          "mapIsCurrent": false,
        },
        "revealed": 0,
        "tiles": 0,
      }
    `);
  });
});
