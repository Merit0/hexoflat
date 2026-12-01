import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import type { HeroProfile } from '@hexoflat/engine/abstraction/hero-abstraction';
import { EDimension } from '@hexoflat/engine/dimensions/dimensions';
import { apiClient } from '@/api/client';
import { setAuthToken } from '@/api/auth-token';
import { resetInventorySession } from '@/services/inventory/inventory-session';
import { useHeroDetails } from '@/composables/use-hero-details';
import { fakeWorldSnapshot } from '@/test-support/fake-battle-fixtures';
import { seedFakeSession } from '@/test-support/fake-session';
import { useHeroStore } from './hero-store';

vi.mock('@/services/player/player-socket', async () =>
  (await import('@/test-support/fake-player-server')).fakePlayerSocketModule(),
);
const { fetchHeroMock } = vi.hoisted(() => ({ fetchHeroMock: vi.fn() }));

vi.mock('@/api/Requests', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/api/Requests')>()),
  fetchHero: fetchHeroMock,
}));

const PROFILE: HeroProfile = {
  id: 'hero-progress',
  name: 'Hero',
  origin: EDimension.NOWHERE,
  createdAt: '2026-11-30T00:00:00.000Z',
};

function victories(view: ReturnType<typeof useHeroDetails>): string | null | undefined {
  return view.value.tiles.find((tile) => tile.id === 'victories')?.value;
}

describe('the hero details take steps, health and kills from the progress aggregate', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    seedFakeSession('hero-progress', {});
    vi.spyOn(apiClient, 'get').mockImplementation((path: string) =>
      Promise.resolve(
        (path === '/expeditions/current'
          ? { expeditionId: 'exp-progress', blobs: {} }
          : path === '/player/quest'
            ? { quest: null }
            : fakeWorldSnapshot()) as never,
      ),
    );
    fetchHeroMock.mockResolvedValue(PROFILE);
  });
  afterEach(() => {
    useHeroStore().resetHero();
  });

  it('P1b: shows the aggregate once the session delivered it', async () => {
    seedFakeSession('hero-progress', {});
    const { resetFakePlayerServer } = await import('@/test-support/fake-player-server');
    resetFakePlayerServer('hero-progress', (progress) => {
      progress.health = { current: 2, bonus: 0, debt: 0 };
      progress.steps = 7;
      progress.kills = 4;
    });
    const store = useHeroStore();
    const view = useHeroDetails();
    expect(await store.getHero()).toBe(true);
    expect(view.value.hearts).toEqual({ current: 2, max: 3, count: 3 });
    expect(view.value.steps).toBe(7);
    expect(victories(view)).toBe('4');
  });

  it('P1b, B13: without the aggregate the details show loading, never 3/3', async () => {
    setAuthToken(null);
    resetInventorySession();
    const store = useHeroStore();
    const view = useHeroDetails();
    expect(await store.getHero()).toBe(true);
    expect(store.progressReady).toBe(false);
    expect(view.value.hearts).toBeNull();
    expect(view.value.steps).toBeNull();
    expect(view.value.scout).toBeNull();
    expect(victories(view)).toBeNull();
  });

  it('P1b: steps follow every progress projection, not a local counter', async () => {
    const store = useHeroStore();
    const view = useHeroDetails();
    expect(await store.getHero()).toBe(true);
    const { applyProgress } = await import('@/services/inventory/inventory-sync');
    applyProgress({
      revision: 9,
      state: { steps: 31, kills: 2, health: { current: 1.5, bonus: 0, debt: 0 } },
    });
    expect(view.value.steps).toBe(31);
    expect(view.value.hearts).toEqual({ current: 1.5, max: 3, count: 3 });
    expect(victories(view)).toBe('2');
  });
});
