import type { DomainEvent } from '@hexoflat/engine/commands/types';
import { DELVE_CLOSE_REASONS, type DelveCloseReason } from '@hexoflat/engine/delves/delve-record';
import { i18n } from '@/i18n';
import { useHeroToolStore } from '@/stores/hero-tool-store';

function delveClosedKey(reason: DelveCloseReason): string {
  return `delve.closed.${reason}`;
}

export function delveLocaleKeys(): string[] {
  return DELVE_CLOSE_REASONS.map(delveClosedKey);
}

export function delveClosedOf(
  events: readonly DomainEvent[],
): { reason: DelveCloseReason; closedUntilDay: number } | null {
  const closed = events.find(({ type }) => type === 'DELVE_CLOSED');
  return closed ? (closed.payload as { reason: DelveCloseReason; closedUntilDay: number }) : null;
}

export function announceDelveClosed(events: readonly DomainEvent[]): void {
  const closed = delveClosedOf(events);
  if (!closed) return;
  const text = i18n.global.t(delveClosedKey(closed.reason), { n: closed.closedUntilDay });
  const tone = closed.reason === 'BOSS' ? 'success' : 'warn';
  useHeroToolStore().setActionMessage(text, null, null, tone);
}

export function announceDelvePuzzleLost(events: readonly DomainEvent[]): void {
  if (!events.some(({ type }) => type === 'DELVE_ENTRY_PUZZLE_LOST')) return;
  useHeroToolStore().setActionMessage(i18n.global.t('delve.puzzleLost'), null, null, 'warn');
}

export function announceDelveBossDefeated(events: readonly DomainEvent[]): void {
  if (!events.some(({ type }) => type === 'DELVE_BOSS_DEFEATED')) return;
  useHeroToolStore().setActionMessage(
    i18n.global.t('delve.bossPortalRevealed'),
    null,
    null,
    'success',
  );
}
