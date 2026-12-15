import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { toRaw } from 'vue';
import type HexMapModel from '@hexoflat/engine/map/models/hex-map-model';
import type { HexTileModel } from '@hexoflat/engine/map/models/hex-tile-model';
import { HexObjectFactory } from '@hexoflat/engine/factory/hex-object-factory';
import { HEXOBJECT_KEYS } from '@hexoflat/engine/registry/hexobjects-registry';
import { holdServedWorld, seedFakeSession } from '@/test-support/fake-session';
import { fakeStoredWorldOf } from '@/test-support/fake-player-server';
import { cachedWorldJson } from '@/services/player/world-sync';
import { useWorldMapStore } from './world-map-store';
import { useBattleStore, type BattleServerBridge } from './battle-store';
import { useHeroStore } from './hero-store';
import { fixtureTokenId } from '@hexoflat/engine/boards/token-ids-test-setup';
import { putTestToken } from '@hexoflat/engine/world/game-boards-test-setup';

describe('world persistence: the world is the server document', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    seedFakeSession('hero-persist');
  });

  it('puts the hero where the server document says he stands', () => {
    const served = fakeStoredWorldOf('silesia')!;
    served.heroCoordinates = { columnIndex: 1, rowIndex: 2 };
    holdServedWorld(served);

    useWorldMapStore().loadLocationMap('silesia');

    expect(useHeroStore().heroCoordinates).toEqual({ columnIndex: 1, rowIndex: 2 });
  });

  it('takes the map size from the server document', () => {
    const served = fakeStoredWorldOf('silesia')!;

    useWorldMapStore().loadLocationMap('silesia');

    expect(useWorldMapStore().map?.tiles).toHaveLength(served.map.tiles.length);
  });

  it('cacheServedWorld refreshes the cached document with the changed map', () => {
    const worldStore = useWorldMapStore();
    worldStore.loadLocationMap('silesia');
    const tile = worldStore.map!.tiles.find((candidate) => !candidate.tokenId)!;
    putTestToken(
      toRaw(worldStore.map!) as HexMapModel,
      toRaw(tile) as HexTileModel,
      HexObjectFactory.create(
        fixtureTokenId(HEXOBJECT_KEYS.COINS, tile.coordinates),
        HEXOBJECT_KEYS.COINS,
      ),
    );

    worldStore.cacheServedWorld();

    const cached = JSON.parse(cachedWorldJson('silesia')!) as {
      map: { tiles: { hexobject?: { hexobjectKey: string } | null }[] };
    };
    expect(
      cached.map.tiles.filter((entry) => entry.hexobject?.hexobjectKey === HEXOBJECT_KEYS.COINS)
        .length,
    ).toBeGreaterThan(0);
  });

  it('does not cache anything while no map is loaded', () => {
    const worldStore = useWorldMapStore();
    const before = cachedWorldJson('silesia');

    worldStore.cacheServedWorld();

    expect(cachedWorldJson('silesia')).toBe(before);
  });

  it('reports no engagement for a world without a battle', () => {
    useWorldMapStore().loadLocationMap('silesia');

    expect(useBattleStore().inBattle).toBe(false);
  });

  it('restores an engagement the server holds on the map and requests battle start', async () => {
    const served = fakeStoredWorldOf('silesia')!;
    const [heroTile, squadTile] = served.map.tiles.filter((candidate) => !candidate.tokenId);
    putTestToken(
      served.map,
      squadTile,
      HexObjectFactory.create(
        fixtureTokenId(HEXOBJECT_KEYS.SKELETON_PACK, squadTile.coordinates),
        HEXOBJECT_KEYS.SKELETON_PACK,
      ),
    );
    served.heroCoordinates = { ...heroTile.coordinates };
    const squadId = `${squadTile.coordinates.columnIndex}:${squadTile.coordinates.rowIndex}:skeleton-pack`;
    served.engagement = {
      squadId,
      squadIds: [squadId],
      ambush: false,
      heroAt: { ...heroTile.coordinates },
      heroIds: ['hero-persist'],
      startItems: {},
    };
    holdServedWorld(served);

    useWorldMapStore().loadLocationMap('silesia');

    const battle = useBattleStore();
    expect(battle.engagement?.ambush).toBe(false);
    expect(battle.inBattle).toBe(true);
    const request = vi.fn<BattleServerBridge['request']>().mockResolvedValue({
      ok: true,
      code: null,
      steps: [],
      events: [],
      closed: false,
      result: null,
    });
    battle.bindBridge({ request, onStep: vi.fn(), closed: vi.fn(), restore: vi.fn() });
    await expect(battle.start()).resolves.toBe(true);
    expect(request).toHaveBeenCalledWith({ kind: 'start' });
  });
});
