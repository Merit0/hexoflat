import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import type { HeroProfile } from '@hexoflat/engine/abstraction/hero-abstraction';
import { EDimension } from '@hexoflat/engine/dimensions/dimensions';
import { apiClient } from '@/api/client';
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

const heroFrom = (origin: EDimension): HeroProfile => ({
  id: 'hero-origin',
  name: 'Hero',
  origin,
  createdAt: '2026-11-30T00:00:00.000Z',
});

describe('DA6-6: the hero of the client shows the origin the server sent', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    seedFakeSession('hero-origin');
    vi.spyOn(apiClient, 'get').mockImplementation((path: string) =>
      Promise.resolve(
        (path === '/expeditions/current'
          ? { expeditionId: 'exp-origin', blobs: {} }
          : path === '/player/quest'
            ? { quest: null }
            : fakeWorldSnapshot()) as never,
      ),
    );
  });

  it.each(Object.values(EDimension))('%s', async (origin) => {
    fetchHeroMock.mockResolvedValue(heroFrom(origin));
    const store = useHeroStore();
    expect(await store.getHero()).toBe(true);
    expect(store.hero.origin).toBe(origin);
    store.resetHero();
    expect(store.hero.origin).toBe(EDimension.NOWHERE);
  });
});
