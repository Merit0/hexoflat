import { seedFakeSession, showFakeHeroAt } from '@/test-support/fake-session';
import { forgetAllServerWorlds, forgetServerWorld } from '@/services/player/world-sync';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { useWorldMapStore } from './world-map-store';
import { useHeroStore } from './hero-store';
import { apiClient, ApiError } from '@/api/client';

describe('useWorldMapStore: leaving a location', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    seedFakeSession('hero-wm');
  });

  it('clears the position when the snapshot is missing', () => {
    const worldStore = useWorldMapStore();
    const hero = useHeroStore();
    worldStore.currentLocationKey = 'cave';
    worldStore.currentMapId = 'cave-map-id';
    showFakeHeroAt({ columnIndex: 1, rowIndex: 1 });
    forgetServerWorld('silesia');

    worldStore.goToLocation('silesia');

    expect(hero.nav).toEqual({
      locationKey: 'camping',
      locationMapId: null,
      returnStack: [],
    });
    expect(hero.heroCoordinates).toBeNull();
  });
});

describe('useWorldMapStore: maps come from the server', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    seedFakeSession('hero-wm');
  });

  it('shows silesia as the STATIC board the server built', () => {
    const worldStore = useWorldMapStore();

    worldStore.loadLocationMap('silesia');

    expect(worldStore.descriptor).toMatchObject({ kind: 'STATIC', id: 'silesia' });
    expect(worldStore.snapshot?.cells.length).toBeGreaterThan(0);
    expect(worldStore.worldLoadFailed).toBe(false);
  });

  it('shows cave as the RECIPE board the server built', () => {
    const worldStore = useWorldMapStore();

    worldStore.loadLocationMap('cave');

    expect(worldStore.descriptor).toMatchObject({ kind: 'RECIPE', recipeId: 'cave' });
    expect(worldStore.snapshot?.cells.length).toBeGreaterThan(0);
  });

  it('gives the same board back when the cave is loaded again', () => {
    const worldStore = useWorldMapStore();

    worldStore.loadLocationMap('cave');
    const mapId = worldStore.currentMapId;
    const descriptor = worldStore.descriptor;
    worldStore.snapshot = null;
    worldStore.descriptor = null;
    worldStore.loadLocationMap('cave');

    expect(worldStore.currentMapId).toBe(mapId);
    expect(worldStore.descriptor).toEqual(descriptor);
  });

  it('never generates a map locally: no server document means a load failure and no map', () => {
    const worldStore = useWorldMapStore();
    forgetServerWorld('cave');

    worldStore.loadLocationMap('cave');

    expect(worldStore.worldLoadFailed).toBe(true);
    expect(worldStore.snapshot).toBeNull();
    expect(worldStore.currentMapId).toBeNull();
  });

  it('retryWorldLoad fetches the documents again and loads the map', async () => {
    const worldStore = useWorldMapStore();
    forgetAllServerWorlds();
    worldStore.loadLocationMap('camping');
    expect(worldStore.worldLoadFailed).toBe(true);

    await worldStore.retryWorldLoad();

    expect(worldStore.worldLoadFailed).toBe(false);
    expect(worldStore.snapshot?.cells.length).toBeGreaterThan(0);
  });

  it.each(['reloadLocationMap', 'retryWorldLoad'] as const)(
    'REQ-SAVE-26 preserves the 409 save error in %s even with a cached world',
    async (load) => {
      const world = useWorldMapStore();
      const refusal = new ApiError(409, '', { code: 'SAVE_FORMAT_UNSUPPORTED' });
      world.loadLocationMap('camping');
      expect(world.snapshot).not.toBeNull();

      vi.mocked(apiClient.post).mockRejectedValueOnce(refusal);
      await world[load]('camping');
      expect(world.worldLoadError).toBe('unsupported-save');
      expect(world.snapshot).toBeNull();

      await world.retryWorldLoad();
      expect(world.worldLoadError).toBeNull();
      expect(world.snapshot).not.toBeNull();
    },
  );
});

describe('respawnHeroAtCampingAction: the server already moved the hero', () => {
  it('closes the battle and walks to the camp the server built (REQ-B4-RSP-001)', async () => {
    const { respawnHeroAtCampingAction } = await import('./camp-respawn-action');
    const calls: string[] = [];
    const result = { ok: true, travel: { locationKey: 'camping' } } as never;
    await respawnHeroAtCampingAction(
      { goToLocation: (...args) => calls.push(`go:${args.join(',')}`) },
      result,
      {
        events: { push: () => calls.push('log') },
        battle: { close: () => calls.push('close') },
        installTravel: () => {
          calls.push('install');
          return 'camping';
        },
        isViewingOtherWorldLocation: () => true,
        routeToLocation: () => {
          calls.push('route');
          return Promise.resolve();
        },
      },
    );
    expect(calls).toEqual(['close', 'install', 'go:camping', 'log', 'route']);
  });
});
