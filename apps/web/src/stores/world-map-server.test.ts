import { tokenIdOn } from '@hexoflat/engine/world/token-commands';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { createServerWorld } from '@hexoflat/engine/world/hero-presence-test-setup';
import {
  applyProgress,
  pushHealthFixture,
  settleInventorySync,
} from '@/services/inventory/inventory-sync';
import { getHexNeighbors } from '@hexoflat/engine/utils/hex-utils';
import { fakeEnsureWorld, sentCommands } from '@/test-support/fake-player-server';
import { holdServedWorld, fakeStandIn, seedFakeSession } from '@/test-support/fake-session';
import { useHeroStore } from './hero-store';
import { useWorldMapStore } from './world-map-store';
import { readCachedWorld } from '@/services/world/served-world';
import { parseBoardSnapshot } from '@/services/world/board-snapshot';
import { rememberServerWorld } from '@/services/player/world-sync';
import { NO_GEAR } from '@hexoflat/engine/world/hero-sight-test-setup';
import { testGame } from '@hexoflat/engine/world/game-boards-test-setup';
import { heroCellOf } from '@hexoflat/engine/world/hero-presence';
import { isExplored } from '@hexoflat/engine/world/exploration-test-setup';

vi.mock('@/services/player/player-socket', async () =>
  (await import('@/test-support/fake-player-server')).fakePlayerSocketModule(),
);
vi.mock('@/services/world/location-navigator', () => ({
  navigateToLocation: vi.fn(),
  isViewingOtherWorldLocation: vi.fn(() => false),
  routeToLocation: vi.fn(async () => {}),
}));

const HERO = 'hero-1';

function setup() {
  setActivePinia(createPinia());
  const hero = useHeroStore();
  hero.hero.id = HERO;
  seedFakeSession(HERO);
  hero.loadKnowledge();
  const served = createServerWorld(
    'silesia',
    'served-map',
    'expedition-seed',
    HERO,
    NO_GEAR,
    testGame(),
  );
  holdServedWorld(served);
  fakeStandIn('silesia');
  return { hero, world: useWorldMapStore(), served };
}

describe('a world the server holds', () => {
  beforeEach(() => {
    vi.stubGlobal('navigator', { locks: { request: (_key: string, run: () => unknown) => run() } });
  });

  it('is loaded from the server copy: same map id, same hero place, no local generation', () => {
    const { world, served } = setup();
    world.goToLocation('silesia');
    expect(world.currentMapId).toBe('served-map');
    expect(useWorldMapStore().heroCell).toEqual(heroCellOf(served));
    expect(world.snapshot).toEqual(readCachedWorld('silesia'));
  });

  it('REQ-CMD-04 uses the server quest bindings for each snapshot', () => {
    const { world } = setup();
    const snapshot = readCachedWorld('silesia')!;
    rememberServerWorld({ ...snapshot, questEntrances: { seeker: 'entrance-object' } });
    world.goToLocation('silesia');
    expect(world.snapshot?.questEntrances).toEqual({ seeker: 'entrance-object' });

    rememberServerWorld({ ...snapshot, boardId: 'replacement-map' });
    world.goToLocation('silesia');
    expect(world.snapshot?.questEntrances).toBeUndefined();
  });

  it('REQ-MOVE-45 walks one hex through WORLD_MOVE_TO and takes the fog from the server, without ARRIVE', async () => {
    const { hero, world, served } = setup();
    world.goToLocation('silesia');
    const here = useWorldMapStore().heroCell!;
    const target = getHexNeighbors(here).find((hex) => {
      const tile = served.map.cells.find(
        (t) =>
          t.coordinates.columnIndex === hex.columnIndex && t.coordinates.rowIndex === hex.rowIndex,
      );
      return (
        !!tile &&
        isExplored(served.map, tile.coordinates) &&
        !tokenIdOn(served.map, tile) &&
        tile.cellType === 'ground'
      );
    })!;
    const hiddenBefore = world.snapshot!.cells.filter((cell) => cell.kind === 'hidden').length;
    expect(served.map.cells.filter((t) => !isExplored(served.map, t.coordinates)).length).toBe(
      hiddenBefore,
    );

    const moved = await world.stepOnServer(target);

    expect(moved.moved).toBe(true);
    const reach = parseBoardSnapshot(fakeEnsureWorld('silesia')).reach;
    expect(reach.size).toBeGreaterThan(0);
    expect(world.snapshot?.reach).toEqual(reach);
    expect(useWorldMapStore().heroCell).toEqual(target);
    expect(hero.hero.heroSteps).toBe(1);
    expect(world.snapshot!.cells.filter((cell) => cell.kind === 'hidden').length).toBeLessThan(
      hiddenBefore,
    );
    const types = sentCommands.map((c) => c.command.type);
    expect(types).toContain('WORLD_MOVE_TO');
    expect(types).not.toContain('ARRIVE');
  });

  it('does not move the hero when the server refuses the step', async () => {
    const { world } = setup();
    world.goToLocation('silesia');
    const here = { ...useWorldMapStore().heroCell! };
    const refused = await world.stepOnServer({ columnIndex: 250, rowIndex: 250 });
    expect(refused).toMatchObject({ ok: false });
    expect(sentCommands.some((c) => c.command.type === 'WORLD_MOVE_TO')).toBe(true);
    expect(useWorldMapStore().heroCell).toEqual(here);
  });
});

describe('the hero health lives on the server', () => {
  it('sends a reported health to the server and shows what the server answers', async () => {
    setActivePinia(createPinia());
    const hero = useHeroStore();
    hero.hero.id = HERO;
    seedFakeSession(HERO);
    hero.loadKnowledge();
    hero.hero.maxHealth = 3;
    await pushHealthFixture(1);
    await settleInventorySync();
    expect(sentCommands.some((c) => c.command.type === 'DEV_SET_HEALTH')).toBe(true);
    expect(hero.hero.currentHealth).toBe(1);
    await pushHealthFixture(9);
    await settleInventorySync();
    expect(hero.hero.currentHealth).toBe(3);
  });

  it('follows a maximum the server raised for an equipped shield', () => {
    setActivePinia(createPinia());
    const hero = useHeroStore();
    hero.hero.id = HERO;
    seedFakeSession(HERO);
    hero.loadKnowledge();
    hero.hero.maxHealth = 3;
    applyProgress({
      revision: 5,
      state: { health: { current: 4, bonus: 1, debt: 0 } },
    });
    expect(hero.hero.getEffectiveMaxHealth()).toBe(4);
    expect(hero.hero.currentHealth).toBe(4);
  });
});
