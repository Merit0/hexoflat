import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import type { HeroProfile } from '@hexoflat/engine/abstraction/hero-abstraction';
import { EDimension } from '@hexoflat/engine/dimensions/dimensions';
import { ApiError } from '../api/client';
import { useUserStore } from './user-store';

const { fetchSessionMock, fetchHeroMock, loginMock } = vi.hoisted(() => ({
  fetchSessionMock: vi.fn(),
  fetchHeroMock: vi.fn(),
  loginMock: vi.fn(),
}));

vi.mock('../api/Requests', () => ({
  fetchSession: fetchSessionMock,
  fetchHero: fetchHeroMock,
  login: loginMock,
  register: vi.fn(),
}));

const FAKE_HERO: HeroProfile = {
  id: 'hero-1',
  name: 'Hero',
  origin: EDimension.NOWHERE,
  createdAt: '2026-11-30T00:00:00.000Z',
};

describe('useUserStore restoreSession', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    localStorage.clear();
    fetchSessionMock.mockReset();
    fetchHeroMock.mockReset();
    loginMock.mockReset();
  });

  it('succeeds and populates the store when fetchSession resolves', async () => {
    fetchSessionMock.mockResolvedValue({
      user: { id: 'user-1', username: 'merito', name: 'Merito' },
      accessToken: 'fresh-token',
    });
    fetchHeroMock.mockResolvedValue(FAKE_HERO);

    const store = useUserStore();

    const result = await store.restoreSession();

    expect(result).toBe(true);
    expect(store.isUserLoggedIn).toBe(true);
    expect(store.accessToken).toBe('fresh-token');
    expect(store.error).toBe('');
  });

  it('leaves the store logged-out without surfacing an error when fetchSession rejects with a 401', async () => {
    fetchSessionMock.mockRejectedValue(new ApiError(401, 'Unauthorized'));

    const store = useUserStore();

    const result = await store.restoreSession();

    expect(result).toBe(false);
    expect(store.isUserLoggedIn).toBe(false);
    expect(store.error).toBe('');
    expect(fetchHeroMock).not.toHaveBeenCalled();
  });

  // Regression: restoreSession() used to route through the same
  // clearSessionStorage() call login()/register() use, which wipes
  // localStorage['hero'] — the very key world-map-store's hero position
  // lives under (see main.ts's persist whitelist). Since restoreSession()
  // runs on every page load/refresh, that meant every refresh silently
  // reset the hero back to the map entry point, defeating the point of the
  // httpOnly-cookie session-restore fix.
  it('does not clear localStorage["hero"] — a refresh must not lose world-map-store state', async () => {
    localStorage.setItem('hero', JSON.stringify({ nav: { locationKey: 'cave' } }));
    fetchSessionMock.mockResolvedValue({
      user: { id: 'user-1', username: 'merito', name: 'Merito' },
      accessToken: 'fresh-token',
    });
    fetchHeroMock.mockResolvedValue(FAKE_HERO);

    const store = useUserStore();
    await store.restoreSession();

    expect(localStorage.getItem('hero')).not.toBeNull();
  });

  it('signing in loads no hero: the game loads it when its scene opens', async () => {
    loginMock.mockResolvedValue({
      user: { id: 'user-1', username: 'merito', name: 'Merito' },
      accessToken: 'fresh-token',
    });

    expect(await useUserStore().login('merito', 'secret')).toBe(true);

    expect(fetchHeroMock).not.toHaveBeenCalled();
  });

  it('login still clears any previous session leftovers in localStorage["hero"]', async () => {
    localStorage.setItem('hero', JSON.stringify({ nav: { locationKey: 'cave' } }));
    loginMock.mockResolvedValue({
      user: { id: 'user-1', username: 'merito', name: 'Merito' },
      accessToken: 'fresh-token',
    });
    fetchHeroMock.mockResolvedValue(FAKE_HERO);

    const store = useUserStore();
    await store.login('merito', 'secret');

    expect(localStorage.getItem('hero')).toBeNull();
  });
});
