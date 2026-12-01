import type { ProgressState } from '../aggregates/progress-state';
import type { DomainEvent } from '../commands/types';
import { GAME_DAY_RULES } from '../content/game-day.content';
import { freeDueDelves } from '../delves/delve-record';
import { questBoardForDay } from '../quests/quest-board-state';
import { expireUniqueBuyback } from '../trade/unique-buyback';
import type { GameDay } from './game-day-state';
import { isDelveLocation } from '../registry/location-key';

type DayStartReason = 'first-action' | 'will-spent';

function startReason(day: GameDay | undefined): DayStartReason | null {
  if (!day) return 'first-action';
  return day.willSpent >= GAME_DAY_RULES.willSpent ? 'will-spent' : null;
}

export function gameDayAt(previous: GameDay | undefined, now: number) {
  const reason = startReason(previous);
  const day =
    !reason && previous
      ? previous
      : {
          id: (previous?.id ?? 0) + 1,
          startedAt: Math.max(now, previous?.startedAt ?? now),
          willSpent: 0,
          questsCompleted: 0,
          caveTrips: 0,
        };
  return { day, reason };
}

function willSpent(event: DomainEvent, heroId: string): number {
  if (event.type !== 'WILL_SPENT') return 0;
  const spend = event.payload as { heroId: string; amount: number };
  return spend.heroId === heroId ? spend.amount : 0;
}

function questCompletions(
  events: readonly DomainEvent[],
  heroId: string,
  seeker: { alreadyResolved: boolean } | undefined,
): number {
  const completed = events.filter(
    (event) =>
      (event.type === 'QUEST_CLAIMED' || event.type === 'QUEST_RESOLVED') &&
      (event.payload as { heroId: string }).heroId === heroId,
  ).length;
  if (completed || !seeker || seeker.alreadyResolved) return completed;
  return events.some(
    (event) =>
      event.type === 'QUEST_SUMMARY' && (event.payload as { selfSteps: number }).selfSteps > 0,
  )
    ? 1
    : 0;
}

function caveTrips(before: ProgressState, after: ProgressState, events: readonly DomainEvent[]) {
  if (after.trips <= before.trips) return 0;
  return events.filter((event) => {
    if (event.type !== 'WORLD_TRAVELLED') return false;
    const trip = event.payload as { heroId: string; to: string };
    return trip.heroId === before.knowledge.heroId && isDelveLocation(trip.to);
  }).length;
}

function freeClosedDelves(
  progress: ProgressState,
  dayId: number,
): { progress: ProgressState; events: DomainEvent[] } {
  if (!progress.delves) return { progress, events: [] };
  const { heroId } = progress.knowledge;
  const { delves, events } = freeDueDelves(progress.delves, { heroId, dayId });
  return events.length ? { progress: { ...progress, delves }, events } : { progress, events };
}

function closeTraderDay(
  progress: ProgressState,
  dayId: number,
): { progress: ProgressState; events: DomainEvent[] } {
  const { held, expired } = expireUniqueBuyback(progress.uniqueBuyback, dayId);
  if (expired.length === 0) return { progress, events: [] };
  const instanceIds = expired.map((entry) => entry.token.instanceId);
  const payload = { heroId: progress.knowledge.heroId, dayId, instanceIds };
  return {
    progress: { ...progress, uniqueBuyback: held },
    events: [{ type: 'UNIQUE_BUY_BACK_EXPIRED', payload }],
  };
}

/** Fold one successful, non-replayed command into the day it was executed in. */
export function trackGameDay<T extends { progress: ProgressState; events: DomainEvent[] }>(
  before: ProgressState,
  outcome: T,
  now: number,
  seeker?: { alreadyResolved: boolean },
): T {
  const { reason, day: current } = gameDayAt(before.day, now);
  const heroId = before.knowledge.heroId;
  const spent = outcome.events.reduce((total, event) => total + willSpent(event, heroId), 0);
  const completed = questCompletions(outcome.events, heroId, seeker);
  const trips = caveTrips(before, outcome.progress, outcome.events);
  if (!reason && spent === 0 && completed === 0 && trips === 0) return outcome;

  const day = {
    ...current,
    willSpent: current.willSpent + spent,
    questsCompleted: current.questsCompleted + completed,
    caveTrips: current.caveTrips + trips,
  };
  const played = { ...outcome.progress, day };
  const closed = reason ? closeTraderDay(played, day.id) : { progress: played, events: [] };
  const freed = reason ? freeClosedDelves(closed.progress, day.id) : closed;
  const events = reason
    ? [
        {
          type: 'GAME_DAY_STARTED',
          payload: { heroId, dayId: day.id, startedAt: day.startedAt, reason },
        },
        ...closed.events,
        ...freed.events,
        ...outcome.events,
      ]
    : outcome.events;
  const { progress } = freed;
  return {
    ...outcome,
    progress: progress.quests.board ? questBoardForDay(progress, day.id) : progress,
    events,
  };
}
