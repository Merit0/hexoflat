import { tokenIdOn } from '@hexoflat/engine/world/token-commands';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from 'vue';
import { createPinia, setActivePinia } from 'pinia';
import { HexObjectFactory } from '@hexoflat/engine/factory/hex-object-factory';
import { i18n } from '@/i18n';
import { useBattleStore } from '@/stores/battle-store';
import { useSquadFlow } from '@/services/squads/squad-flow';
import { HEXOBJECT_KEYS } from '@hexoflat/engine/registry/hexobjects-registry';
import { coordinateKey, getHexNeighbors } from '@hexoflat/engine/utils/hex-utils';
import { fakePresence, sentCommands, fakeStoredWorldOf } from '@/test-support/fake-player-server';
import { fakeStandIn, seedFakeSession } from '@/test-support/fake-session';
import {
  fakeEngageSquad,
  fakeEndBattle,
  fakeWorldSnapshot,
} from '@/test-support/fake-battle-fixtures';
import { ensurePresence, settleInventorySync } from '@/services/inventory/inventory-sync';
import { useHeroInventoryStore } from '@/stores/hero-inventory-store';
import { useHeroStore } from '@/stores/hero-store';
import { useWorldMapStore } from '@/stores/world-map-store';
import { fixtureTokenId } from '@hexoflat/engine/boards/token-ids-test-setup';
import { putTestToken } from '@hexoflat/engine/world/game-boards-test-setup';

vi.mock('@/services/player/player-socket', async () =>
  (await import('@/test-support/fake-player-server')).fakePlayerSocketModule(),
);
vi.mock('@/services/world/location-navigator', () => ({
  navigateToLocation: vi.fn(),
  isViewingOtherWorldLocation: vi.fn(() => false),
  routeToLocation: vi.fn(async () => {}),
}));

function startSession(location: 'silesia' | 'cave') {
  const hero = useHeroStore();
  const world = useWorldMapStore();
  const inventory = useHeroInventoryStore();
  hero.hero.id = 'hero-1';
  seedFakeSession('hero-1', { will: 20, skills: { a_crest: 1, a_teleport: 6 } });
  hero.loadKnowledge();
  inventory.hydrate();
  inventory.putToInventory(HEXOBJECT_KEYS.RETURN_SCROLL, 2);
  fakeStandIn(location);
  world.goToLocation(location);
  return { hero, world };
}

describe('the world paths reach the server through commands only', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    vi.stubGlobal('navigator', { locks: { request: (_key: string, run: () => unknown) => run() } });
  });

  it('plays a lost battle on the server and lands the hero at the camp without any dev path (REQ-B4-RSP-002)', async () => {
    const { hero, world } = startSession('silesia');
    const oldMapId = world.currentMapId!;
    await ensurePresence({ locationKey: world.currentLocationKey, mapId: oldMapId });
    const map = fakeStoredWorldOf('silesia')!.map;
    const at = getHexNeighbors(hero.heroCoordinates!).find((c) => {
      const tile = map.tiles.find((t) => coordinateKey(t.coordinates) === coordinateKey(c));
      return tile?.terrain === 'ground' && !tokenIdOn(map, tile) && !tile.exit;
    })!;
    const tile = map.tiles.find((t) => coordinateKey(t.coordinates) === coordinateKey(at))!;
    putTestToken(
      map,
      tile,
      HexObjectFactory.create(
        fixtureTokenId(HEXOBJECT_KEYS.SKELETON_PACK, tile.coordinates),
        HEXOBJECT_KEYS.SKELETON_PACK,
      ),
    );
    const engagement = fakeEngageSquad(at);
    const battle = useBattleStore();
    createApp({
      setup() {
        useSquadFlow();
        return () => null;
      },
    })
      .use(i18n)
      .mount(document.createElement('div'));
    sentCommands.length = 0;
    battle.engage(engagement);

    await vi.waitFor(() => expect(battle.projection).not.toBeNull());
    fakeEndBattle('defeat');
    battle.projection = fakeWorldSnapshot().battleView;
    await battle.leave();
    await settleInventorySync();

    expect(world.currentLocationKey).toBe('camping');
    expect(battle.inBattle).toBe(false);
    expect(fakeStoredWorldOf('silesia')!.mapId).toBe(oldMapId);
    expect(fakePresence()).toMatchObject({ locationKey: 'camping', mapId: world.currentMapId });
    expect(hero.heroCoordinates).not.toBeNull();
    expect(hero.hero.currentHealth).toBe(1);
    const types = sentCommands.map((c) => c.command.type);
    expect(types).toEqual(['WORLD_BATTLE', 'WORLD_BATTLE']);
  });

  it('keeps no battle path on the dev commands while a fight is open and won (REQ-B4-SPY-001)', async () => {
    const { hero, world } = startSession('silesia');
    await ensurePresence({ locationKey: world.currentLocationKey, mapId: world.currentMapId! });
    const map = fakeStoredWorldOf('silesia')!.map;
    const at = getHexNeighbors(hero.heroCoordinates!).find((c) => {
      const t = map.tiles.find((x) => coordinateKey(x.coordinates) === coordinateKey(c));
      return t?.terrain === 'ground' && !tokenIdOn(map, t) && !t.exit;
    })!;
    const tile = map.tiles.find((t) => coordinateKey(t.coordinates) === coordinateKey(at))!;
    putTestToken(
      map,
      tile,
      HexObjectFactory.create(
        fixtureTokenId(HEXOBJECT_KEYS.SKELETON_PACK, tile.coordinates),
        HEXOBJECT_KEYS.SKELETON_PACK,
      ),
    );
    const engagement = fakeEngageSquad(at);
    const battle = useBattleStore();
    createApp({
      setup() {
        useSquadFlow();
        return () => null;
      },
    })
      .use(i18n)
      .mount(document.createElement('div'));
    sentCommands.length = 0;
    battle.engage(engagement);
    await vi.waitFor(() => expect(battle.projection).not.toBeNull());
    fakeEndBattle('victory');
    battle.projection = fakeWorldSnapshot().battleView;
    await battle.leave();
    await settleInventorySync();

    expect(battle.inBattle).toBe(false);
    expect(world.currentLocationKey).toBe('silesia');
    const types = sentCommands.map((c) => c.command.type);
    expect(types.some((type) => type.startsWith('DEV_'))).toBe(false);
  });
});
