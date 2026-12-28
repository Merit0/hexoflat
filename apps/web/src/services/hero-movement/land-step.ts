import type { ClientEngagement } from '@hexoflat/engine/squads/engagement';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import { i18n } from '@/i18n';
import { InvalidWorldResponseError } from '@/services/inventory/world-command-result';
import { inventorySession } from '@/services/inventory/inventory-session';
import { isRecoveredRefusal } from '@/services/world/held-map';
import { useGameEventsStore } from '@/stores/game-events-store';
import { useBannerMessageStore } from '@/stores/banner-message-store';

interface SteppingHero {
  hero: { name: string };
  announceAmbush(): void;
}

const { t } = i18n.global;
const blocked = () => t('moveBlocked.blockedTile');
const inBattle = () => t('moveBlocked.inBattle');
const effortGone = () => t('effort.gone');
type RefusalMessage = { text: () => string; icon?: 'will' };

const refusalMessages = new Map<string, RefusalMessage>([
  ['BLOCKED', { text: blocked }],
  ['INVALID_STEP', { text: () => t('moveBlocked.tooFar') }],
  ['NOT_ON_EXIT', { text: blocked }],
  ['NO_NEIGHBOUR', { text: blocked }],
  ['BATTLE_OPEN', { text: inBattle }],
  ['IN_COMBAT', { text: inBattle }],
  ['INSUFFICIENT_WILL', { text: () => t('moveBlocked.noWill'), icon: 'will' }],
  ['WILL_NOT_EMPTY', { text: effortGone }],
  ['EFFORT_CHALLENGE_NOT_FOUND', { text: effortGone }],
  ['IN_CAMPING', { text: effortGone }],
  ['PORTAL_EXPIRED', { text: () => t('moveBlocked.portalExpired') }],
  ['DUNGEON_CLOSED', { text: () => t('moveBlocked.dungeonClosed') }],
]);

const CONFLICT_CODES: ReadonlySet<string> = new Set(['REVISION_CONFLICT', 'conflict']);

export function isStepConflict(code: string | undefined): boolean {
  return code !== undefined && CONFLICT_CODES.has(code);
}

export function showStepRefusal(code: string | undefined): void {
  if (isRecoveredRefusal(code) || inventorySession.status !== 'live' || isStepConflict(code))
    return;
  const message = refusalMessages.get(code ?? '');
  useBannerMessageStore().showMessage(
    message?.text() ??
      (code ? t('moveBlocked.refusedWithCode', { code }) : t('moveBlocked.refused')),
    message?.icon,
  );
}

export function announceConfirmedStep(
  hero: SteppingHero,
  at: Readonly<IHexCoordinates> | null,
  engagement: ClientEngagement | null,
): void {
  if (!at) throw new InvalidWorldResponseError('Missing confirmed step coordinates');
  if (engagement) hero.announceAmbush();
  useGameEventsStore().push(
    hero.hero.name,
    `${t('battle.actionName.move')} [${at.columnIndex}, ${at.rowIndex}]`,
    'INFO',
  );
}
