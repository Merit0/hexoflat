import { tokenIdOn } from '@hexoflat/engine/world/token-commands';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { createServerWorld } from '@hexoflat/engine/world/hero-presence-test-setup';
import { HexObjectFactory } from '@hexoflat/engine/factory/hex-object-factory';
import { HEXOBJECT_KEYS, type THexobjectKey } from '@hexoflat/engine/registry/hexobjects-registry';
import { EHexActionType } from '@hexoflat/engine/enums/hex-action-type';
import {
  applyProgress,
  pushHealthFixture,
  settleInventorySync,
} from '@/services/inventory/inventory-sync';
import { useHeroInventoryStore } from './hero-inventory-store';
import { useHeroToolStore } from './hero-tool-store';
import { getHexNeighbors } from '@hexoflat/engine/utils/hex-utils';
import {
  fakeEnsureWorld,
  fakePresence,
  fakeStoredWorld,
  fakeStoredWorldOf,
  sentCommands,
} from '@/test-support/fake-player-server';
import { holdServedWorld, fakeStandIn, seedFakeSession } from '@/test-support/fake-session';
import { useHeroStore } from './hero-store';
import { useWorldMapStore } from './world-map-store';
import { readCachedWorld } from '@/services/world/served-world';
import { parseBoardSnapshot } from '@/services/world/board-snapshot';
import { rememberServerWorld } from '@/services/player/world-sync';
import { inventorySession } from '@/services/inventory/inventory-session';
import { NO_GEAR } from '@hexoflat/engine/map/hero-fog-test-setup';
import { fixtureTokenId } from '@hexoflat/engine/boards/token-ids-test-setup';
import { putTestToken, testGame } from '@hexoflat/engine/world/game-boards-test-setup';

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
    const { hero, world, served } = setup();
    world.goToLocation('silesia');
    expect(world.currentMapId).toBe('served-map');
    expect(hero.heroCoordinates).toEqual(served.heroCoordinates);
    expect(world.snapshot).toEqual(readCachedWorld('silesia'));
    expect(world.map).toBeNull();
  });

  it('leaves simulation startup to the active board when a world is loaded', () => {
    const { world } = setup();
    const start = vi.spyOn(world, 'startWorldLoop');
    world.goToLocation('silesia');
    expect(start).not.toHaveBeenCalled();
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
    const here = hero.heroCoordinates!;
    const target = getHexNeighbors(here).find((hex) => {
      const tile = served.map.tiles.find(
        (t) =>
          t.coordinates.columnIndex === hex.columnIndex && t.coordinates.rowIndex === hex.rowIndex,
      );
      return !!tile && tile.isRevealed && !tokenIdOn(served.map, tile) && tile.terrain === 'ground';
    })!;
    const hiddenBefore = world.snapshot!.cells.filter((cell) => cell.kind === 'hidden').length;
    expect(served.map.tiles.filter((t) => !t.isRevealed).length).toBe(hiddenBefore);

    const moved = await world.stepOnServer(target);

    expect(moved.moved).toBe(true);
    const reach = parseBoardSnapshot(fakeEnsureWorld('silesia')).reach;
    expect(reach.size).toBeGreaterThan(0);
    expect(world.snapshot?.reach).toEqual(reach);
    expect(hero.heroCoordinates).toEqual(target);
    expect(hero.hero.heroSteps).toBe(1);
    expect(world.snapshot!.cells.filter((cell) => cell.kind === 'hidden').length).toBeLessThan(
      hiddenBefore,
    );
    const types = sentCommands.map((c) => c.command.type);
    expect(types).toContain('WORLD_MOVE_TO');
    expect(types).not.toContain('ARRIVE');
  });

  it('does not move the hero when the server refuses the step', async () => {
    const { hero, world } = setup();
    world.goToLocation('silesia');
    const here = { ...hero.heroCoordinates! };
    const refused = await world.stepOnServer({ columnIndex: 250, rowIndex: 250 });
    expect(refused).toMatchObject({ ok: false });
    expect(sentCommands.some((c) => c.command.type === 'WORLD_MOVE_TO')).toBe(true);
    expect(hero.heroCoordinates).toEqual(here);
  });
});

describe('actions and ticks through the server', () => {
  beforeEach(() => {
    vi.stubGlobal('navigator', { locks: { request: (_key: string, run: () => unknown) => run() } });
  });

  function withBottle(key: string = HEXOBJECT_KEYS.HEALTH_BOTTLE) {
    setActivePinia(createPinia());
    const hero = useHeroStore();
    hero.hero.id = HERO;
    seedFakeSession(HERO);
    hero.loadKnowledge();
    const served = createServerWorld(
      'camping',
      'camp-map',
      'expedition-seed',
      HERO,
      NO_GEAR,
      testGame(),
    );
    const spot = getHexNeighbors(served.heroCoordinates!).find((hex) => {
      const tile = served.map.tiles.find(
        (t) =>
          t.coordinates.columnIndex === hex.columnIndex && t.coordinates.rowIndex === hex.rowIndex,
      );
      return !!tile && !tokenIdOn(served.map, tile) && tile.terrain === 'ground';
    })!;
    const tile = served.map.tiles.find(
      (t) =>
        t.coordinates.columnIndex === spot.columnIndex && t.coordinates.rowIndex === spot.rowIndex,
    )!;
    putTestToken(
      served.map,
      tile,
      HexObjectFactory.create(fixtureTokenId(key, spot), key as THexobjectKey),
    );
    tile.isRevealed = true;
    holdServedWorld(served);
    const world = useWorldMapStore();
    world.goToLocation('camping');
    return { hero, world, tile: world.getTileAt(spot)!, spot };
  }

  function expireOnBothSides(spot: { columnIndex: number; rowIndex: number }) {
    const ended = Date.now() - 1;
    const sameCell = (tile: { coordinates: { columnIndex: number; rowIndex: number } }) =>
      tile.coordinates.columnIndex === spot.columnIndex &&
      tile.coordinates.rowIndex === spot.rowIndex;
    useWorldMapStore().getTileAt(spot)!.pendingAction!.endsAt = ended;
    fakeStoredWorldOf('camping')!.map.tiles.find(sameCell)!.pendingAction!.endsAt = ended;
  }

  it('starts an action on the server, locks the tool from the recorded effect and sends no SPEND_WILL', async () => {
    const { world, tile } = withBottle();
    const tool = useHeroToolStore();
    const outcome = await world.executeHexAction(tile, EHexActionType.TAKE, HEXOBJECT_KEYS.HAND);
    expect(outcome.ok).toBe(true);
    expect(tool.isLocked).toBe(true);
    expect(tile.pendingAction?.type).toBe(EHexActionType.TAKE);
    const types = sentCommands.map((c) => c.command.type);
    expect(types).toContain('WORLD_ACTION');
    expect(types).not.toContain('SPEND_WILL');
  });

  it('finishes the action with a server tick: the loot reaches the bag and the tool is freed', async () => {
    const { world, tile, spot } = withBottle();
    const tool = useHeroToolStore();
    await world.executeHexAction(tile, EHexActionType.TAKE, HEXOBJECT_KEYS.HAND);
    expireOnBothSides(spot);
    await world.serverTick();
    expect(sentCommands.some((c) => c.command.type === 'WORLD_TICK')).toBe(true);
    expect(tool.isLocked).toBe(false);
    expect(tokenIdOn(fakeStoredWorldOf('camping')!.map, tile)).toBeNull();
    const bag = useHeroInventoryStore();
    expect(bag.items.some((item) => item.key === HEXOBJECT_KEYS.HEALTH_BOTTLE)).toBe(true);
  });

  it('keeps a background tick quiet while the server holds the hero in another place', async () => {
    const { world, tile } = withBottle();
    await world.executeHexAction(tile, EHexActionType.TAKE, HEXOBJECT_KEYS.HAND);
    inventorySession.presence = {
      locationKey: 'silesia',
      mapId: 'silesia-map',
      coordinates: { columnIndex: 3, rowIndex: 3 },
    };
    sentCommands.length = 0;
    tile.pendingAction!.endsAt = Date.now() - 1;
    await world.serverTick();
    expect(sentCommands.map((c) => c.command.type)).toEqual([]);
    expect(inventorySession.presence.locationKey).toBe('silesia');
  });

  it('ticks again once the shown world is the place the server holds', async () => {
    const { world, tile } = withBottle();
    await world.executeHexAction(tile, EHexActionType.TAKE, HEXOBJECT_KEYS.HAND);
    sentCommands.length = 0;
    tile.pendingAction!.endsAt = Date.now() - 1;
    await world.serverTick();
    expect(sentCommands.map((c) => c.command.type)).toEqual(['WORLD_TICK']);
  });

  it('shows the server refusal and leaves the tool free', async () => {
    const { world, tile } = withBottle();
    const tool = useHeroToolStore();
    const outcome = await world.executeHexAction(tile, EHexActionType.CUT, HEXOBJECT_KEYS.HAND);
    expect(outcome.ok).toBe(false);
    expect(tool.isLocked).toBe(false);
  });

  it('heals at a fire from the recorded heal effect while the hand still rests on it', async () => {
    const { hero, world, tile, spot } = withBottle(HEXOBJECT_KEYS.FIREPLACE);
    const tool = useHeroToolStore();
    hero.hero.maxHealth = 3;
    await pushHealthFixture(1);
    await settleInventorySync();
    tool.activeTool = HEXOBJECT_KEYS.HAND;
    tool.isDragging = true;
    tool.hover = { ...spot };
    const started = await world.executeHexAction(tile, EHexActionType.USE, HEXOBJECT_KEYS.HAND);
    expect(started.ok).toBe(true);
    expireOnBothSides(spot);
    await world.serverTick();
    expect(hero.hero.currentHealth).toBe(2);
    expect(tool.isLocked).toBe(true);
    tool.isDragging = false;
    expireOnBothSides(spot);
    await world.serverTick();
    expect(hero.hero.currentHealth).toBe(3);
    expect(tool.isLocked).toBe(false);
  });
});

describe('travel through the server', () => {
  beforeEach(() => {
    vi.stubGlobal('navigator', { locks: { request: (_key: string, run: () => unknown) => run() } });
  });

  it('enters the cave through the gate the server charged, with the server map and place', async () => {
    setActivePinia(createPinia());
    const hero = useHeroStore();
    hero.hero.id = HERO;
    seedFakeSession(HERO);
    hero.loadKnowledge();
    const silesia = createServerWorld('silesia', 'silesia-map', 'seed', HERO, NO_GEAR, testGame());
    const spot = getHexNeighbors(silesia.heroCoordinates!).find((hex) => {
      const tile = silesia.map.tiles.find(
        (t) =>
          t.coordinates.columnIndex === hex.columnIndex && t.coordinates.rowIndex === hex.rowIndex,
      );
      return !!tile && !tokenIdOn(silesia.map, tile) && tile.terrain === 'ground';
    })!;
    const gate = silesia.map.tiles.find(
      (t) =>
        t.coordinates.columnIndex === spot.columnIndex && t.coordinates.rowIndex === spot.rowIndex,
    )!;
    putTestToken(
      silesia.map,
      gate,
      HexObjectFactory.create(
        fixtureTokenId(HEXOBJECT_KEYS.CAVE_ENTRANCE, spot),
        HEXOBJECT_KEYS.CAVE_ENTRANCE,
        {
          delveProfileId: 'silesia-cave-north',
        },
      ),
    );
    gate.isRevealed = true;
    holdServedWorld(silesia);
    fakeStandIn('silesia');
    const world = useWorldMapStore();
    world.goToLocation('silesia');
    const tile = world.getTileAt(spot)!;

    const outcome = await world.executeHexAction(tile, EHexActionType.ENTER, HEXOBJECT_KEYS.HAND);

    expect(outcome.ok).toBe(true);
    expect(world.currentLocationKey).toBe('cave');
    expect(sentCommands.map((c) => c.command.type)).toContain('WORLD_TRAVEL');
    expect(hero.knowledge!.current).toBe(48);
    expect(fakePresence()).toMatchObject({ locationKey: 'cave', mapId: world.currentMapId });
    expect(fakeStoredWorld(world.currentMapId!)).not.toBeNull();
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
