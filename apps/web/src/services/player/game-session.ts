import { setSpriteFallbackLog } from '@hexoflat/engine/tokens/sprite-fallback-log';
import { loadContentMessages } from '@/i18n/content-messages';
import { useUserStore } from '@/stores/user-store';
import { useHeroStore } from '@/stores/hero-store';
import { useWorldMapStore } from '@/stores/world-map-store';
import { useOverlayStore } from '@/stores/overlay-store';
import { endPlayerSession } from '@/services/inventory/inventory-sync';

type UserStore = ReturnType<typeof useUserStore>;

interface GameSession {
  heroOfUser: string | null;
}

const sessions = new WeakMap<UserStore, GameSession>();

function leaveGame(session: GameSession): void {
  endPlayerSession();
  useOverlayStore().closeOverlay();
  useWorldMapStore().clearAllWorlds();
  useHeroStore().resetHero();
  session.heroOfUser = null;
}

function sessionOf(userStore: UserStore): GameSession {
  const known = sessions.get(userStore);
  if (known) return known;
  const session: GameSession = { heroOfUser: null };
  sessions.set(userStore, session);
  userStore.$onAction(({ name }) => {
    if (name === 'logout') leaveGame(session);
  }, true);
  return session;
}

export async function enterGame(): Promise<void> {
  if (import.meta.env.DEV) setSpriteFallbackLog((message) => console.warn(message));
  const userStore = useUserStore();
  const session = sessionOf(userStore);
  await loadContentMessages();
  const userId = userStore.user.getId();
  if (session.heroOfUser === userId) return;
  if (session.heroOfUser !== null) leaveGame(session);
  if (await useHeroStore().getHero()) session.heroOfUser = userId;
}
