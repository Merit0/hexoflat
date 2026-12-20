import { HexObjectFactory } from '@hexoflat/engine/factory/hex-object-factory';
import { tokenOn } from '@hexoflat/engine/world/token-commands';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import {
  battleWith,
  hero as battleHero,
  skeleton,
} from '@hexoflat/engine/battle/battle-test-setup';
import { projectBattleForViewer } from '@hexoflat/engine/battle/projection';
import { CAMP_PORTAL_SPOT } from '@hexoflat/engine/content/boards/camp-portal-spot';
import { HEXOBJECT_KEYS } from '@hexoflat/engine/registry/hexobjects-registry';
import { MapRegistry } from '@hexoflat/engine/registry/world-map-registry';
import type HexMapModel from '@hexoflat/engine/map/models/hex-map-model';
import { coordinateKey, getHexNeighbors, hexDistance } from '@hexoflat/engine/utils/hex-utils';
import { serializeWorld } from '@hexoflat/engine/world/server-world';
import { i18n } from '@/i18n';
import { applyDelveProjection } from '@/services/delves/delve-projection';
import { reachTreeOf } from '@/services/world/board-snapshot';
import { refusedWorldCommand } from '@/services/inventory/world-command-result';
import * as servedWorld from '@/services/world/served-world';
import {
  fakeConnector,
  fakeProgressRow,
  fakeStoredWorldOf,
} from '@/test-support/fake-player-server';
import {
  fakeStandAt,
  fakeStandIn,
  seedFakeSession,
  showFakeHeroAt,
} from '@/test-support/fake-session';
import { useBattleStore } from '@/stores/battle-store';
import { testDeploy } from '@/stores/battle-store.fixture';
import { useHeroInventoryStore } from '@/stores/hero-inventory-store';
import { useHeroStore } from '@/stores/hero-store';
import { useWorldMapStore } from '@/stores/world-map-store';
import { sendWorldCommand } from '@/services/inventory/inventory-sync';
import { usePortal } from './use-portal';
import { putTestToken } from '@hexoflat/engine/world/game-boards-test-setup';
import { participantsOf } from '@hexoflat/engine/battle/participants';

vi.mock('@/services/player/player-socket', async () =>
  (await import('@/test-support/fake-player-server')).fakePlayerSocketModule(),
);
vi.mock('@/services/world/location-navigator', () => ({
  navigateToLocation: vi.fn(),
  isViewingOtherWorldLocation: vi.fn(() => false),
  routeToLocation: vi.fn(async () => {}),
}));

const SCROLL = HEXOBJECT_KEYS.RETURN_SCROLL;
const PORTAL = HEXOBJECT_KEYS.RETURN_PORTAL;

function portalHexes(map: HexMapModel) {
  return map.tiles
    .filter((tile) => tokenOn(map, tile)?.hexobjectKey === PORTAL)
    .map((tile) => coordinateKey(tile.coordinates));
}

function storedPortalHexes(locationKey: 'camping' | 'silesia') {
  const saved = fakeStoredWorldOf(locationKey)!.map;
  return portalHexes(saved).length;
}

beforeEach(() => {
  setActivePinia(createPinia());
  vi.stubGlobal('navigator', { locks: { request: (_key: string, run: () => unknown) => run() } });
});

function startInSilesia(
  will = 20,
  scrolls = 5,
  skills: Record<string, number> = { a_crest: 1, a_teleport: 6 },
) {
  const hero = useHeroStore();
  const world = useWorldMapStore();
  const inventory = useHeroInventoryStore();
  hero.hero.id = 'hero-1';
  seedFakeSession('hero-1', { will, skills });
  hero.loadKnowledge();
  inventory.hydrate();
  if (scrolls) inventory.putToInventory(SCROLL, scrolls);

  fakeStandIn('silesia');
  world.goToLocation('silesia');
  const map = world.map as HexMapModel;
  const target = getHexNeighbors(hero.heroCoordinates!).find((c) => {
    const tile = map.tiles.find((t) => coordinateKey(t.coordinates) === coordinateKey(c));
    return tile?.terrain === 'ground' && !tile.tokenId && !tile.exit;
  })!;
  return { hero, world, inventory, target, startHex: { ...hero.heroCoordinates! } };
}

describe('usePortal', () => {
  it('opens a portal: spends 5 Will and one scroll, places the portal, stores the link', async () => {
    const { hero, world, inventory, target } = startInSilesia(20, 2);
    const scrollsBefore = inventory.countItem(SCROLL);

    const outcome = await usePortal().openPortal(target);

    expect(outcome.ok).toBe(true);
    expect(hero.knowledge!.current).toBe(15);
    expect(inventory.countItem(SCROLL)).toBe(scrollsBefore - 1);
    expect(portalHexes(world.map as HexMapModel)).toEqual([coordinateKey(target)]);
    expect(hero.portal).toMatchObject({
      originLocationKey: 'silesia',
      originHex: target,
      campHex: CAMP_PORTAL_SPOT,
    });
  });

  it('reports the engine refusal reason and changes nothing when Will is short', async () => {
    const { hero, world, inventory, target } = startInSilesia(4);

    const outcome = await usePortal().openPortal(target);

    expect(outcome).toEqual({ ok: false, reason: 'INSUFFICIENT_WILL' });
    expect(hero.knowledge!.current).toBe(4);
    expect(inventory.countItem(SCROLL)).toBeGreaterThan(0);
    expect(portalHexes(world.map as HexMapModel)).toEqual([]);
    expect(hero.portal).toBeNull();
  });

  it('previews the refusal in words for every R3 case the UI can hit', () => {
    const { target, inventory } = startInSilesia(20, 0);
    inventory.items = inventory.items.filter((item) => item.key !== SCROLL);

    expect(usePortal().previewOpen(target)).toEqual({ ok: false, reason: 'NO_SCROLL' });
  });

  describe('Teleport skill', () => {
    function withTeleport(will: number, rank: number, scrolls = 1) {
      const setup = startInSilesia(will, scrolls, rank ? { a_crest: 1, a_teleport: rank } : {});
      return setup;
    }

    it('previews the ranked Will price', () => {
      const { target } = withTeleport(20, 2);
      expect(usePortal().previewOpen(target)).toMatchObject({ ok: true, cost: 9 });
    });

    it('previews the price together with an insufficient-Will refusal', () => {
      const { target } = withTeleport(2, 1);
      expect(usePortal().previewOpen(target)).toEqual({
        ok: false,
        reason: 'INSUFFICIENT_WILL',
        cost: 10,
      });
    });

    it('previews that only Angels can fly when the skill is locked', () => {
      const { target } = withTeleport(20, 0);
      expect(usePortal().previewOpen(target)).toEqual({ ok: false, reason: 'NOT_AN_ANGEL' });
    });

    it('refuses without the skill and keeps both the scroll and the Will', async () => {
      const { hero, world, inventory, target } = withTeleport(20, 0);
      const scrollsBefore = inventory.countItem(SCROLL);

      const outcome = await usePortal().openPortal(target);

      expect(outcome).toEqual({ ok: false, reason: 'NOT_AN_ANGEL' });
      expect(hero.knowledge!.current).toBe(20);
      expect(inventory.countItem(SCROLL)).toBe(scrollsBefore);
      expect(portalHexes(world.map as HexMapModel)).toEqual([]);
    });

    it('opens with the skill, spending the ranked Will and one scroll', async () => {
      const { hero, inventory, target } = withTeleport(20, 10);
      const scrollsBefore = inventory.countItem(SCROLL);

      const outcome = await usePortal().openPortal(target);

      expect(outcome.ok).toBe(true);
      expect(hero.knowledge!.current).toBe(19);
      expect(inventory.countItem(SCROLL)).toBe(scrollsBefore - 1);
    });
  });

  it('walks the whole loop: origin -> camp portal -> back, both portals gone', async () => {
    const { hero, world, target } = startInSilesia();
    const portal = usePortal();
    await portal.openPortal(target);

    const there = await portal.enterPortal();

    expect(there.ok).toBe(true);
    expect(world.currentLocationKey).toBe('camping');
    expect(portalHexes(world.map as HexMapModel)).toEqual([coordinateKey(CAMP_PORTAL_SPOT)]);
    expect(hexDistance(hero.heroCoordinates!, CAMP_PORTAL_SPOT)).toBe(1);
    expect(hero.portal).not.toBeNull();

    const back = await portal.enterPortal();

    expect(back.ok).toBe(true);
    expect(world.currentLocationKey).toBe('silesia');
    expect(hexDistance(hero.heroCoordinates!, target)).toBe(1);
    expect(hero.portal).toBeNull();
    expect(portalHexes(world.map as HexMapModel)).toEqual([]);
    expect(storedPortalHexes('camping')).toBe(0);
  });

  it('puts the camp portal on the nearest free hex when the camp spot is taken', async () => {
    const { hero, world, target, startHex } = startInSilesia();
    const portal = usePortal();
    await portal.openPortal(target);
    const camp = fakeStoredWorldOf('camping')!.map;
    const spotTile = camp.tiles.find(
      (t) => coordinateKey(t.coordinates) === coordinateKey(CAMP_PORTAL_SPOT),
    )!;
    putTestToken(
      camp,
      spotTile,
      HexObjectFactory.create('camping:blocker', HEXOBJECT_KEYS.FIREPLACE),
    );
    showFakeHeroAt({ ...startHex });

    await portal.enterPortal();

    const campHex = hero.portal!.campHex!;
    expect(coordinateKey(campHex)).not.toBe(coordinateKey(CAMP_PORTAL_SPOT));
    expect(hexDistance(campHex, CAMP_PORTAL_SPOT)).toBe(1);
    expect(portalHexes(world.map as HexMapModel)).toEqual([coordinateKey(campHex)]);
  });

  it('REQ-BOARD-013 closes a portal pair when the server walk crosses an atlas exit', async () => {
    const hero = useHeroStore();
    const world = useWorldMapStore();
    hero.hero.id = 'hero-1';
    seedFakeSession('hero-1', { will: 20, skills: { a_crest: 1, a_teleport: 6 } });
    const inventory = useHeroInventoryStore();
    inventory.hydrate();
    inventory.putToInventory(SCROLL, 1);
    fakeStandIn('silesia');
    world.goToLocation('silesia');
    const map = fakeStoredWorldOf('silesia')!.map;
    const portalTarget = getHexNeighbors(hero.heroCoordinates!).find((at) => {
      const tile = map.tileAt(at);
      return tile?.terrain === 'ground' && !tile.exit && !tokenOn(map, tile);
    })!;
    const opened = await sendWorldCommand('WORLD_PORTAL_OPEN', {
      expectedMapId: world.currentMapId!,
      target: portalTarget,
    });
    expect(opened.ok).toBe(true);
    expect(fakeProgressRow().state.portal).not.toBeNull();
    const { target, from } = fakeConnector('silesia', 'N');
    fakeStandAt('silesia', from);
    world.goToLocation('silesia');

    const crossed = await world.stepOnServer(target);

    expect(crossed).toMatchObject({ ok: true, moved: true });
    expect(world.currentLocationKey).toBe('silesia-north');
    expect(fakeProgressRow().state.portal).toBeNull();
    expect(storedPortalHexes('silesia')).toBe(0);
  });

  it('REQ-DELVE-009 the camp portal returns to the same hex in the dungeon', async () => {
    const hero = useHeroStore();
    const world = useWorldMapStore();
    const inventory = useHeroInventoryStore();
    hero.hero.id = 'hero-1';
    seedFakeSession('hero-1', { will: 20, skills: { a_crest: 1, a_teleport: 6 } });
    hero.loadKnowledge();
    inventory.hydrate();
    inventory.putToInventory(SCROLL, 1);
    expect(MapRegistry.get('cave').boardKind).toBe('DUNGEON');
    fakeStandIn('cave');
    world.goToLocation('cave');
    const startHex = hero.heroCoordinates;
    const mapId = world.currentMapId;
    const map = world.map as HexMapModel;
    const target = getHexNeighbors(hero.heroCoordinates!).find((c) => {
      const tile = map.tiles.find((t) => coordinateKey(t.coordinates) === coordinateKey(c));
      return tile?.terrain === 'ground' && !tile.tokenId && !tile.exit;
    })!;
    const portal = usePortal();

    expect(portal.previewOpen(target)).toMatchObject({ ok: true, oneWay: false });
    await portal.openPortal(target);
    expect(hero.portal!.campHex).not.toBeNull();

    await portal.enterPortal();

    expect(world.currentLocationKey).toBe('camping');
    expect(portalHexes(world.map as HexMapModel)).toHaveLength(1);

    expect((await portal.enterPortal()).ok).toBe(true);
    expect(world.currentMapId).toBe(mapId);
    expect(hero.heroCoordinates).toEqual(startHex);
  });
});

it('REQ-DELVE-009 asks about the projected cooldown before sending a flee', async () => {
  const { hero, world, inventory } = startInSilesia(20, 1);
  fakeStandIn('cave');
  world.goToLocation('cave');
  const caveId = world.currentMapId!;
  applyDelveProjection({
    delveEntrances: {
      'silesia.10-3': { status: 'OPEN', inside: true, fleeUntilDay: 2, recommendedCapacity: 80 },
    },
  });
  const fight = battleWith([
    battleHero({ columnIndex: 9, rowIndex: 8 }, { id: hero.hero.id }),
    skeleton('enemy', { columnIndex: 10, rowIndex: 8 }),
  ]);
  const battle = useBattleStore();
  battle.deploy = testDeploy(projectBattleForViewer(fight, 'heroes').creatures);
  battle.projection = projectBattleForViewer(fight, 'heroes');
  const send = vi.spyOn(servedWorld, 'portalCommandOnServer').mockResolvedValue({
    ...refusedWorldCommand('', caveId),
    ok: true,
    reach: reachTreeOf([]),
    travel: { locationKey: 'camping', world: serializeWorld(fakeStoredWorldOf('camping')!) },
  });
  const portal = usePortal();
  const confirm = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true);
  vi.stubGlobal('confirm', confirm);

  try {
    expect(await portal.fleeDelve()).toEqual({ ok: false });
    expect(confirm).toHaveBeenCalledWith(i18n.global.t('delve.fleeConfirm', { n: 2 }));
    expect(send).not.toHaveBeenCalled();
    expect(battle.isOpen).toBe(true);
    expect(inventory.countItem(SCROLL)).toBe(1);

    expect(await portal.fleeDelve()).toEqual({ ok: true });
    expect(world.currentLocationKey).toBe('camping');
    expect(battle.isOpen).toBe(false);
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({ mapId: caveId }),
      'WORLD_PORTAL_FLEE',
      { battleId: fight.id, closedUntilDay: 2 },
    );
  } finally {
    send.mockRestore();
    vi.unstubAllGlobals();
    applyDelveProjection({});
  }
});
