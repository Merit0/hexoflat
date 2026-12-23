import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { useUserStore } from '@/stores/user-store';
import { enterGame } from './game-session';

const { getHero, resetHero, clearAllWorlds, endPlayerSession, loadContentMessages, loginMock } =
  vi.hoisted(() => ({
    getHero: vi.fn(),
    resetHero: vi.fn(),
    clearAllWorlds: vi.fn(),
    endPlayerSession: vi.fn(),
    loadContentMessages: vi.fn(),
    loginMock: vi.fn(),
  }));

vi.mock('@/stores/hero-store', () => ({ useHeroStore: () => ({ getHero, resetHero }) }));
vi.mock('@/stores/world-map-store', () => ({ useWorldMapStore: () => ({ clearAllWorlds }) }));
vi.mock('@/services/inventory/inventory-sync', () => ({ endPlayerSession }));
vi.mock('@/i18n/content-messages', () => ({ loadContentMessages }));
vi.mock('@/api/Requests', () => ({
  fetchSession: vi.fn(),
  login: loginMock,
  register: vi.fn(),
}));

async function signIn(id: string) {
  loginMock.mockResolvedValue({
    user: { id, username: id, name: id },
    accessToken: `token-${id}`,
  });
  await useUserStore().login(id, 'secret');
}

describe('game session', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    vi.clearAllMocks();
    getHero.mockResolvedValue(true);
    loadContentMessages.mockResolvedValue(undefined);
  });

  it('loads the content texts and the hero when the game is entered', async () => {
    await signIn('user-1');

    await enterGame();

    expect(loadContentMessages).toHaveBeenCalledOnce();
    expect(getHero).toHaveBeenCalledOnce();
  });

  it('loads the hero once for the same signed-in user', async () => {
    await signIn('user-1');

    await enterGame();
    await enterGame();

    expect(getHero).toHaveBeenCalledOnce();
  });

  it('signing out ends the player session and resets the hero and the worlds', async () => {
    await signIn('user-1');
    await enterGame();

    useUserStore().logout();

    expect(endPlayerSession).toHaveBeenCalledOnce();
    expect(resetHero).toHaveBeenCalledOnce();
    expect(clearAllWorlds).toHaveBeenCalledOnce();
  });

  it('another user entering the game gets a fresh game and their own hero', async () => {
    await signIn('user-1');
    await enterGame();
    await signIn('user-2');

    await enterGame();

    expect(resetHero).toHaveBeenCalledOnce();
    expect(getHero).toHaveBeenCalledTimes(2);
  });

  it('tries the hero again on the next entry when loading it failed', async () => {
    getHero.mockResolvedValueOnce(false);
    await signIn('user-1');

    await enterGame();
    await enterGame();

    expect(getHero).toHaveBeenCalledTimes(2);
  });
});
