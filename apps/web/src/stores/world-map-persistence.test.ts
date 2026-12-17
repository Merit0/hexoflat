import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { apiClient } from '@/api/client';
import { isReadonly } from 'vue';
import { InvalidBoardSnapshotError } from '@/services/world/board-snapshot';
import { tokenIdOn } from '@hexoflat/engine/world/token-commands';
import { HexObjectFactory } from '@hexoflat/engine/factory/hex-object-factory';
import { HEXOBJECT_KEYS } from '@hexoflat/engine/registry/hexobjects-registry';
import { fakeStandIn, holdServedWorld, seedFakeSession } from '@/test-support/fake-session';
import { fakeStoredWorldOf } from '@/test-support/fake-player-server';
import { cachedServerWorld, cacheServerWorld } from '@/services/player/world-sync';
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

    expect(useWorldMapStore().snapshot?.cells).toHaveLength(served.map.tiles.length);
  });

  it('REQ-BOARD-012 loads the readonly cached snapshot without creating a map', () => {
    const world = useWorldMapStore();

    world.loadLocationMap('silesia');

    expect(world.snapshot).toBe(cachedServerWorld('silesia'));
    expect(isReadonly(world.snapshot?.cells)).toBe(true);
    expect(world.map).toBeNull();
  });

  it('REQ-BOARD-012 rejects a cached snapshot with an extra key', () => {
    const snapshot = cachedServerWorld('silesia')!;

    expect(() => cacheServerWorld({ ...snapshot, unexpected: true })).toThrow(
      InvalidBoardSnapshotError,
    );
    expect(cachedServerWorld('silesia')).toBe(snapshot);
  });

  it('REQ-CMD-04 rejects an extra field in the board portion of a refetch', async () => {
    const world = useWorldMapStore();
    world.loadLocationMap('silesia');
    const before = world.snapshot;
    vi.mocked(apiClient.get).mockResolvedValueOnce({
      ...before,
      battleView: null,
      serverNowMs: 1,
      unexpected: true,
    });

    await expect(world.refetchWorld()).resolves.toBeUndefined();
    expect(world.snapshot).toBe(before);
  });

  it('REQ-CMD-04 recovers a malformed GET snapshot from the held-location ensure endpoint', async () => {
    fakeStandIn('silesia');
    const world = useWorldMapStore();
    world.loadLocationMap('silesia');
    const before = world.snapshot;
    vi.mocked(apiClient.get).mockResolvedValueOnce({ ...before, unexpected: true });
    vi.mocked(apiClient.post).mockClear();

    await world.refetchWorld();

    expect(apiClient.post).toHaveBeenCalledWith(
      '/player/world/ensure',
      { locationKey: 'silesia' },
      { headers: { 'X-Player-Session': '' } },
    );
    expect(world.snapshot).not.toBe(before);
    expect(world.snapshot).toMatchObject({ boardId: before?.boardId });
  });

  it('REQ-SAVE-29 shows a load error when ensure returns a malformed snapshot', async () => {
    const world = useWorldMapStore();
    world.loadLocationMap('silesia');
    vi.mocked(apiClient.post).mockResolvedValueOnce({ ...world.snapshot, unexpected: true });

    await expect(world.reloadLocationMap('silesia')).resolves.toBe(false);

    expect(world.worldLoadError).toBe('unavailable');
    expect(world.snapshot).toBeNull();
  });

  it('does not cache anything while no map is loaded', () => {
    const worldStore = useWorldMapStore();
    const before = cachedServerWorld('silesia');

    worldStore.cacheServedWorld();

    expect(cachedServerWorld('silesia')).toBe(before);
  });

  it('reports no engagement for a world without a battle', () => {
    useWorldMapStore().loadLocationMap('silesia');

    expect(useBattleStore().inBattle).toBe(false);
  });

  it('restores an engagement the server holds on the map and requests battle start', async () => {
    const served = fakeStoredWorldOf('silesia')!;
    const [heroTile, squadTile] = served.map.tiles.filter(
      (candidate) => !tokenIdOn(served.map, candidate),
    );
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
