import { i18n } from '@/i18n';
import { inventorySession } from '@/services/inventory/inventory-session';
import { isRecoveredRefusal } from '@/services/world/held-map';
import { useBannerMessageStore } from '@/stores/banner-message-store';

const { t } = i18n.global;
const blocked = () => t('moveBlocked.blockedTile');
const inBattle = () => t('moveBlocked.inBattle');
const effortGone = () => t('effort.gone');

interface RefusalMessage {
  readonly text: () => string;
  readonly icon?: 'will';
}
type RefusalMessages = Readonly<Record<string, RefusalMessage>>;

const STEP_REFUSALS: RefusalMessages = {
  BLOCKED: { text: blocked },
  INVALID_STEP: { text: () => t('moveBlocked.tooFar') },
  NOT_ON_EXIT: { text: blocked },
  NO_NEIGHBOUR: { text: blocked },
  BATTLE_OPEN: { text: inBattle },
  IN_COMBAT: { text: inBattle },
  INSUFFICIENT_WILL: { text: () => t('moveBlocked.noWill'), icon: 'will' },
};

const EFFORT_REFUSALS: RefusalMessages = {
  WILL_NOT_EMPTY: { text: effortGone },
  EFFORT_CHALLENGE_NOT_FOUND: { text: effortGone },
  IN_CAMPING: { text: effortGone },
};

const PORTAL_REFUSALS: RefusalMessages = {
  PORTAL_EXPIRED: { text: () => t('moveBlocked.portalExpired') },
  PORTAL_IN_CAMP: { text: () => t('moveBlocked.scrollInCamp') },
  TELEPORT_LOCKED: { text: () => t('moveBlocked.teleportLocked') },
  ANGELS_ONLY: { text: () => t('moveBlocked.angelsOnly') },
  PORTAL_ALREADY_OPEN: { text: () => t('moveBlocked.portalAlreadyOpen') },
  NO_PORTAL_SPACE: { text: () => t('moveBlocked.noPortalSpace') },
  DUNGEON_CLOSED: { text: () => t('moveBlocked.dungeonClosed') },
  UNKNOWN_DELVE_PROFILE: { text: () => t('moveBlocked.dungeonClosed') },
};

const REFUSALS = new Map(
  Object.entries({ ...STEP_REFUSALS, ...EFFORT_REFUSALS, ...PORTAL_REFUSALS }),
);

const CONFLICT_CODES: ReadonlySet<string> = new Set(['REVISION_CONFLICT', 'conflict']);

export function isStepConflict(code: string | undefined): boolean {
  return code !== undefined && CONFLICT_CODES.has(code);
}

export function showRefusal(code: string | undefined): void {
  if (isRecoveredRefusal(code) || inventorySession.status !== 'live' || isStepConflict(code))
    return;
  const message = REFUSALS.get(code ?? '');
  useBannerMessageStore().showMessage(
    message?.text() ??
      (code ? t('moveBlocked.refusedWithCode', { code }) : t('moveBlocked.refused')),
    message?.icon,
  );
}
