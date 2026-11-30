import type { DomainEvent } from '@hexoflat/engine/commands/types';
import type { DelveEntranceView } from '@hexoflat/engine/delves/delve-projection';
import { DELVE_CLOSE_REASONS, type DelveCloseReason } from '@hexoflat/engine/delves/delve-record';
import type { HexInfoView } from '@/services/hex-info/build-hex-info';
import { i18n } from '@/i18n';
import { useHeroToolStore } from '@/stores/hero-tool-store';

type Translate = (key: string, params?: Record<string, unknown>) => string;

const REJECT_REASONS: readonly string[] = ['DELVE_CLOSED', 'DELVE_DISABLED', 'NOT_A_DELVE'];
const STATES = ['FREE', 'OPEN', 'CLOSED'] as const;

export function delveLocaleKeys(): string[] {
  return [
    ...REJECT_REASONS.map((reason) => `delve.reject.${reason}`),
    ...STATES.map((state) => `delve.state.${state}`),
    ...DELVE_CLOSE_REASONS.map((reason) => `delve.closed.${reason}`),
  ];
}

export function delveRefusalText(events: readonly DomainEvent[], t: Translate): string | null {
  const rejected = events.find(({ type }) => type === 'DELVE_REJECTED');
  if (!rejected) return null;
  const { reason, closedUntilDay } = rejected.payload as {
    reason: string;
    closedUntilDay?: number;
  };
  if (!REJECT_REASONS.includes(reason)) return null;
  return t(`delve.reject.${reason}`, { n: closedUntilDay ?? 0 });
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
  const text = i18n.global.t(`delve.closed.${closed.reason}`, { n: closed.closedUntilDay });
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

export function withDelveEntrance(
  info: HexInfoView,
  entrance: DelveEntranceView,
  t: Translate,
): HexInfoView {
  const { status, closedUntilDay, recommendedCapacity } = entrance;
  if (entrance.blocked) {
    return {
      ...info,
      tags: [...info.tags, { id: 'delve-blocked', label: t('delve.blocked'), tone: 'warn' }],
    };
  }
  return {
    ...info,
    note: t('delve.recommended', { n: recommendedCapacity }),
    tags: [
      ...info.tags,
      {
        id: `delve-${status}`,
        label: t(`delve.state.${status}`, { n: closedUntilDay ?? 0 }),
        tone: status === 'CLOSED' ? 'warn' : 'good',
      },
    ],
  };
}
