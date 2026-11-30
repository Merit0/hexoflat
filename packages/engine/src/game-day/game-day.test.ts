import { describe, expect, it } from 'vitest';
import { emptyProgressState, type ProgressState } from '../aggregates/progress-state';
import { upcastAggregate } from '../aggregates/registry';
import type { DomainEvent } from '../commands/types';
import { GAME_DAY_RULES } from '../content/game-day.content';
import { WILL_SPEND_REASONS } from '../knowledge/will';
import { trackGameDay } from './game-day';

const heroId = 'hero';
const beforeMidnight = Date.UTC(2026, 10, 23, 23, 59, 59, 999);
const will = (amount: number, reason = 'step', actor = heroId): DomainEvent => ({
  type: 'WILL_SPENT',
  payload: { heroId: actor, amount, reason },
});
const claim = { type: 'QUEST_CLAIMED', payload: { heroId } };
const travel = { type: 'WORLD_TRAVELLED', payload: { heroId, to: 'cave' } };
const fresh = emptyProgressState(heroId);
const initial = trackGameDay(fresh, { progress: fresh, events: [] }, beforeMidnight).progress;

function apply(
  progress: ProgressState,
  events: DomainEvent[],
  now = beforeMidnight,
  alreadyResolved?: boolean,
) {
  return trackGameDay(
    progress,
    { progress, events },
    now,
    alreadyResolved === undefined ? undefined : { alreadyResolved },
  );
}

describe('game day', () => {
  it('loads pre-day saves and round trips the first played day without changing the quest log', () => {
    const previous = upcastAggregate('progress', 11, fresh, { heroId });
    expect(previous.day).toBeUndefined();
    const started = apply(previous, [will(2)]);
    expect(started.progress.day).toEqual({
      id: 1,
      startedAt: beforeMidnight,
      willSpent: 2,
      questsCompleted: 0,
      caveTrips: 0,
    });
    expect(started.progress.quests).toBe(previous.quests);
    expect(
      upcastAggregate('progress', 11, JSON.parse(JSON.stringify(started.progress)), { heroId }),
    ).toEqual(started.progress);
  });

  it('REQ-DELVE-017 neither UTC midnight nor a long absence ends the day', () => {
    const played = apply(initial, [will(10)]).progress;
    for (const now of [beforeMidnight + 1, Date.UTC(2026, 11, 2)]) {
      expect(apply(played, [], now).progress).toBe(played);
      const spent = apply(played, [will(1)], now);
      expect(spent.progress.day).toMatchObject({ id: 1, willSpent: 11 });
      expect(spent.events).toEqual([will(1)]);
    }
  });

  it.each([
    ['questsCompleted', claim],
    ['caveTrips', travel],
  ] as const)('REQ-DELVE-017 the counter %s never ends the day', (counter, event) => {
    const before = { ...initial, day: { ...initial.day!, [counter]: 99 } };
    const next = trackGameDay(
      before,
      { progress: { ...before, trips: 1 }, events: [event] },
      beforeMidnight,
    );
    expect(next.progress.day).toMatchObject({ id: 1, [counter]: 100 });
    expect(next.events).toEqual([event]);
  });

  it('REQ-DELVE-017 a day ends after 500 spent Will, on the following command', () => {
    expect(GAME_DAY_RULES).toEqual({ willSpent: 500 });
    const below = apply(initial, [will(499)]).progress;
    expect(apply(below, []).progress).toBe(below);
    const reached = apply(below, [will(1)]);
    expect(reached.progress.day).toMatchObject({ id: 1, willSpent: 500 });
    expect(reached.events.map((event) => event.type)).not.toContain('GAME_DAY_STARTED');
    const next = apply(reached.progress, [will(3)], beforeMidnight + 5);
    expect(next.events).toEqual([
      {
        type: 'GAME_DAY_STARTED',
        payload: { heroId, dayId: 2, startedAt: beforeMidnight + 5, reason: 'will-spent' },
      },
      will(3),
    ]);
    expect(next.progress.day).toMatchObject({ id: 2, willSpent: 3 });
  });

  it.each(WILL_SPEND_REASONS)('REQ-DELVE-017 Will spent as %s counts', (reason) => {
    expect(apply(initial, [will(7, reason)]).progress.day?.willSpent).toBe(7);
  });

  it('counts only the own spending of the hero and real cave trips', () => {
    const events = [
      will(2),
      will(25, 'quest', 'another-hero'),
      { type: 'WILL_GRANTED', payload: { heroId, amount: 10 } },
      travel,
    ];
    expect(apply(initial, events).progress.day).toMatchObject({ willSpent: 2, caveTrips: 0 });
    const elsewhere = trackGameDay(
      initial,
      {
        progress: { ...initial, trips: 1 },
        events: [{ type: 'WORLD_TRAVELLED', payload: { heroId, to: 'silesia' } }],
      },
      beforeMidnight,
    );
    expect(elsewhere.progress.day).toMatchObject({ caveTrips: 0 });
  });

  it('counts Claim and first Seeker resolution, then skips its collection, pause and closing summary', () => {
    const resolved = { type: 'QUEST_RESOLVED', payload: { heroId, outcome: 'treasure' } };
    const done = apply(initial, [claim, resolved], beforeMidnight, false).progress;
    const closing = { type: 'QUEST_SUMMARY', payload: { selfSteps: 10, outcome: 'treasure' } };
    for (const event of [
      { type: 'QUEST_READY', payload: { heroId } },
      { type: 'QUEST_PAUSED', payload: { heroId } },
      closing,
    ])
      expect(apply(done, [event], beforeMidnight, true).progress.day?.questsCompleted).toBe(2);
  });

  it.each([0, 1])('counts a Seeker failure only if played (%d moves)', (selfSteps) => {
    const summary = { type: 'QUEST_SUMMARY', payload: { selfSteps, outcome: 'stranded' } };
    const failed = apply(initial, [summary], beforeMidnight, false);
    expect(failed.progress.day?.questsCompleted).toBe(selfSteps);
  });
});
