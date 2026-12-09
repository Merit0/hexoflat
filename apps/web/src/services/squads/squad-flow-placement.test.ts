import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, toRaw } from 'vue';
import { createPinia, setActivePinia } from 'pinia';
import { BATTLE_RULES } from '@hexoflat/engine/battle/battle-content';
import { HexObjectFactory } from '@hexoflat/engine/factory/hex-object-factory';
import { HEXOBJECT_KEYS } from '@hexoflat/engine/registry/hexobjects-registry';
import type HexMapModel from '@hexoflat/engine/map/models/hex-map-model';
import { coordinateKey, getHexNeighbors } from '@hexoflat/engine/utils/hex-utils';
import { i18n } from '@/i18n';
import { buildBattleView } from '@/composables/battle-view';
import { useBattleStore } from '@/stores/battle-store';
import { useHeroStore } from '@/stores/hero-store';
import { useWorldMapStore } from '@/stores/world-map-store';
import { ensurePresence } from '@/services/inventory/inventory-sync';
import { fakeCurrentWorld, sentCommands } from '@/test-support/fake-player-server';
import { fakeStandIn, seedFakeSession } from '@/test-support/fake-session';
import { fakeEngageSquad } from '@/test-support/fake-battle-fixtures';
import { useSquadFlow } from './squad-flow';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import { fixtureTokenId } from '@hexoflat/engine/boards/token-ids-test-setup';
import { putTestToken } from '@hexoflat/engine/world/game-boards-test-setup';
import { participantsOf, positionOf } from '@hexoflat/engine/battle/participants';

vi.mock('@/services/player/player-socket', async () =>
  (await import('@/test-support/fake-player-server')).fakePlayerSocketModule(),
);
vi.mock('@/services/world/location-navigator', () => ({
  navigateToLocation: vi.fn(),
  isViewingOtherWorldLocation: vi.fn(() => false),
  routeToLocation: vi.fn(async () => {}),
}));

const SRC = join(__dirname, '..', '..');
const PLACEMENT_RULES =
  /\b(planSquadBattle|planListedSquadBattle|deploySquads|deployBattle|deploymentZones|approachDirection|generateBattlefield|battlefieldSeed|engagedSquads|listedEngagedSquads|heroBattleCreature|battlePlacementOf)\b/;
const DEV_BATTLEFIELD = 'a-game-scenes/battle-scene/';

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === 'test-support' ? [] : sources(path);
    return /\.(ts|vue)$/.test(entry.name) && !/\.(test|spec)\.ts$/.test(entry.name) ? [path] : [];
  });
}

function engageBesideHero() {
  const hero = useHeroStore();
  const world = useWorldMapStore();
  hero.hero.id = 'hero-1';
  hero.hero.name = 'Merito';
  seedFakeSession('hero-1', { will: 20 });
  hero.loadKnowledge();
  fakeStandIn('silesia');
  world.goToLocation('silesia');
  const map = world.map as HexMapModel;
  const tile = getHexNeighbors(hero.heroCoordinates!)
    .map((at) => map.tiles.find((t) => coordinateKey(t.coordinates) === coordinateKey(at)))
    .find((t) => t?.terrain === 'ground' && !t.hexobject && !t.exit)!;
  putTestToken(
    toRaw(map),
    toRaw(tile),
    HexObjectFactory.create(
      fixtureTokenId(HEXOBJECT_KEYS.SKELETON_PACK, tile.coordinates),
      HEXOBJECT_KEYS.SKELETON_PACK,
    ),
  );
  return { world, engagement: fakeEngageSquad(tile.coordinates) };
}

describe('REQ-BT-02 the web renders the battle placement the server sends', () => {
  beforeEach(() => setActivePinia(createPinia()));

  it('no game source computes a battle placement; only the dev battlefield page does', () => {
    const found = sources(SRC)
      .filter((path) => PLACEMENT_RULES.test(readFileSync(path, 'utf8')))
      .map((path) => relative(SRC, path));
    expect(found.every((path) => path.startsWith(DEV_BATTLEFIELD))).toBe(true);
    expect(found).not.toHaveLength(0);
  });

  it('draws the creatures and biome of the server start with no other placement data', async () => {
    const { world, engagement } = engageBesideHero();
    await ensurePresence({ locationKey: world.currentLocationKey, mapId: world.currentMapId! });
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
    expect(battle.isOpen).toBe(false);

    await vi.waitFor(() => expect(battle.isOpen).toBe(true));
    const served = fakeCurrentWorld()!.battle!;
    expect(sentCommands.map(({ command }) => command.payload)).toEqual([
      { heroId: 'hero-1', kind: 'start' },
    ]);
    expect(battle.projection!.placement).toEqual({ biome: served.placement!.biome });
    expect(battle.deploy).toMatchObject({
      biome: served.placement!.biome,
      ambush: engagement.ambush,
      names: { 'hero-1': 'Merito' },
    });
    expect(Object.keys(battle.deploy!).sort()).toEqual(['ambush', 'biome', 'names', 'place']);
    expect(battle.localHeroIds).toEqual(['hero-1']);
    const view = buildBattleView({
      deploy: battle.deploy,
      projection: battle.projection,
      localHeroIds: battle.localHeroIds,
      lastHeroEvents: battle.lastHeroEvents,
      turnStartWill: battle.turnStartWill,
      ui: {
        stage: 'move',
        mode: 'move',
        hand: null,
        swapHand: 'left',
        hover: null,
        toolAt: null,
      },
      rules: BATTLE_RULES,
      nameOf: (id) => id,
    });
    const placed = ({ id, pos }: { id: string; pos: IHexCoordinates }) => ({ id, pos });
    expect(view.board!.scene.biome).toBe(served.placement!.biome);
    expect(view.board!.scene.creatures.map(placed)).toEqual(
      participantsOf(served).map((c) => placed({ id: c.id, pos: positionOf(served, c) })),
    );
    expect(view.board!.overlay).toBeDefined();
  });
});
