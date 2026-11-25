import { afterEach, describe, expect, it } from 'vitest';
import { CAVE_MODEL } from '../content/boards/models/cave';
import { BOARD_MODELS } from '../content/boards/models';
import { DELVE_PROFILES, DELVE_TABLE_RULES } from '../content/delves';
import { emptyProgressState } from '../aggregates/progress-state';
import { AGGREGATES, upcastAggregate } from '../aggregates/registry';
import { trackGameDay } from '../game-day/game-day';
import { GAME_DAY_RULES } from '../content/game-day.content';
import { KNOWLEDGE_RULES } from '../knowledge/math';
import { createDelveWorld } from '../world/delve-world';
import { serializeWorld, worldDropContext } from '../world/server-world';
import { runBoardPipeline } from '../boards/pipeline/run-board-pipeline';
import {
  closeDelve,
  delveLevelSeed,
  delveSeed,
  delveStatus,
  emptyDelves,
  freeDueDelves,
  openDelve,
  planDelveLevels,
} from './delve-record';
import { HERO, NORTH, PROFILE, SECRET, WEST, enter, types } from './delve-test-setup';

describe('REQ-DELVE-005 the cooldown', () => {
  function closedOnDay(dayId: number) {
    const { delves } = enter(undefined);
    return closeDelve(delves, delves.records[NORTH], { heroId: HERO, dayId, reason: 'EXHAUSTED' })
      .delves;
  }

  it('REQ-DELVE-005 CLOSED refuses until closedUntilDay; then the entrance is FREE with a new seed', () => {
    const delves = closedOnDay(7);
    const old = delves.records[NORTH];
    expect(delveStatus(delves, NORTH, 7)).toBe('CLOSED');
    expect(delveStatus(delves, NORTH, 8)).toBe('FREE');
    const out = enter(delves, NORTH, { dayId: 8 });
    expect(types(out)).toEqual(['DELVE_FREED', 'DELVE_OPENED']);
    expect(out.events[0].payload).toMatchObject({ reason: 'COOLDOWN' });
    expect(out.delves.records[NORTH].seed).not.toBe(old.seed);
    expect(out.delves.opened[NORTH]).toBe(2);
  });

  it('REQ-DELVE-005 a new game day removes due records only and emits DELVE_FREED', () => {
    const open = enter(closedOnDay(1), WEST).delves;
    expect(freeDueDelves(open, { heroId: HERO, dayId: 1 })).toEqual({ delves: open, events: [] });
    const freed = freeDueDelves(open, { heroId: HERO, dayId: 2 });
    expect(Object.keys(freed.delves.records)).toEqual([WEST]);
    expect(types(freed)).toEqual(['DELVE_FREED']);
    expect(freed.delves.opened[NORTH]).toBe(1);
  });

  it('REQ-DELVE-005 the game day frees the record right after GAME_DAY_STARTED', () => {
    const progress = {
      ...emptyProgressState(HERO),
      delves: closedOnDay(1),
      day: {
        id: 1,
        startedAt: 1,
        willSpent: GAME_DAY_RULES.willSpent - 1,
        questsCompleted: 0,
        caveTrips: 0,
      },
    };
    const step = { type: 'WILL_SPENT', payload: { heroId: HERO, amount: 1, reason: 'step' } };
    const reached = trackGameDay(progress, { progress, events: [step] }, 5);
    expect(reached.progress.delves).toEqual(progress.delves);
    const next = trackGameDay(reached.progress, { progress: reached.progress, events: [step] }, 6);
    expect(types(next)).toEqual(['GAME_DAY_STARTED', 'DELVE_FREED', 'WILL_SPENT']);
    expect(next.progress.delves?.records).toEqual({});
  });

  it('REQ-DELVE-005 a delve closed by the command that opens the day keeps its whole cooldown', () => {
    const before = {
      ...emptyProgressState(HERO),
      day: { id: 1, startedAt: 1, willSpent: 500, questsCompleted: 0, caveTrips: 0 },
    };
    const progress = { ...before, delves: closedOnDay(2) };
    const next = trackGameDay(before, { progress, events: [] }, 5);
    expect(next.progress.day?.id).toBe(2);
    expect(next.progress.delves?.records[NORTH].closedUntilDay).toBe(3);
  });
});

describe('REQ-DELVE-006 the same inputs give the same delve', () => {
  it('REQ-DELVE-006 500 seeds: the same seed, profile and version give the same levels', () => {
    for (let n = 1; n <= 500; n += 1) {
      const profile = DELVE_PROFILES[n % DELVE_PROFILES.length];
      const input = { heroId: HERO, entranceId: NORTH, secret: `secret-${n}`, profile };
      const [first, second] = [0, 1].map(() => openDelve(emptyDelves(), input).record);
      expect(second).toEqual(first);
      const planned = planDelveLevels(profile, () => first.levels[0].mapId);
      expect(planned).toEqual(first.levels);
      const params = { tier: profile.tier };
      const seed = delveLevelSeed(first.seed, 0);
      const [board, again] = [0, 1].map(() => runBoardPipeline(CAVE_MODEL, { seed, params }));
      expect(JSON.stringify(again.map.toJSON())).toBe(JSON.stringify(board.map.toJSON()));
      expect(again.descriptor).toEqual(board.descriptor);
    }
  }, 120_000);

  it('REQ-DELVE-006 the built level is the same too, with its chests and drop context', () => {
    for (const profile of DELVE_PROFILES) {
      const { record } = openDelve(emptyDelves(), {
        heroId: HERO,
        entranceId: NORTH,
        secret: SECRET,
        profile,
      });
      const [first, second] = [0, 1].map(() => createDelveWorld(record, HERO));
      expect(JSON.stringify(serializeWorld(second))).toBe(JSON.stringify(serializeWorld(first)));
      expect(worldDropContext(first).mapTier).toBe(profile.tier);
      expect(first.mapId).toBe(record.levels[0].mapId);
      expect(first.descriptor).toMatchObject({
        recipeId: profile.caveRecipe,
        params: { tier: profile.tier },
      });
    }
  });

  it('REQ-DELVE-006 every opening has its own seed and map id', () => {
    const seeds = new Set<string>();
    const mapIds = new Set<string>();
    let delves = emptyDelves();
    for (let n = 0; n < 500; n += 1) {
      const opened = openDelve(delves, {
        heroId: HERO,
        entranceId: NORTH,
        secret: SECRET,
        profile: PROFILE,
      });
      delves = opened.delves;
      seeds.add(opened.record.seed);
      mapIds.add(opened.record.levels[0].mapId);
    }
    expect(seeds.size).toBe(500);
    expect(mapIds.size).toBe(500);
  });

  it('the seed depends on the server secret, the hero, the entrance and the counter', () => {
    const base = delveSeed(SECRET, HERO, NORTH, 1);
    expect(delveSeed(SECRET, HERO, NORTH, 1)).toBe(base);
    for (const other of [
      delveSeed('other', HERO, NORTH, 1),
      delveSeed(SECRET, 'hero-2', NORTH, 1),
      delveSeed(SECRET, HERO, WEST, 1),
      delveSeed(SECRET, HERO, NORTH, 2),
    ])
      expect(other).not.toBe(base);
  });
});

describe('the recipe version', () => {
  afterEach(() => {
    BOARD_MODELS.cave = CAVE_MODEL;
  });

  it('an open delve is never rebuilt after the recipe version changes; a new delve uses it', () => {
    const { delves } = enter(undefined);
    BOARD_MODELS.cave = { ...CAVE_MODEL, version: CAVE_MODEL.version + 1 };
    const again = enter(delves);
    expect(again.entered?.fresh).toBe(false);
    expect(again.delves.records[NORTH].levels[0].recipeVersion).toBe(CAVE_MODEL.version);
    const other = enter(delves, WEST);
    expect(other.entered?.record.levels[0].recipeVersion).toBe(CAVE_MODEL.version + 1);
    expect(createDelveWorld(other.entered!.record, HERO).descriptor).toMatchObject({
      version: CAVE_MODEL.version + 1,
    });
  });
});

describe('the table rules of a delve', () => {
  it.each(Object.entries(DELVE_TABLE_RULES))('%s is one sentence', (_key, rule) => {
    expect(rule).toMatch(/^[A-Z][^.]+\.$/);
  });

  it('names the numbers of the content', () => {
    expect(DELVE_TABLE_RULES.gameDay).toContain(String(GAME_DAY_RULES.willSpent));
    expect(DELVE_TABLE_RULES.willCapacity).toContain(String(KNOWLEDGE_RULES.maxCapacity));
  });
});

describe('the delves of a hero in the progress', () => {
  const progress = { ...emptyProgressState(HERO), delves: enter(undefined).delves };

  it('survive a save and are absent in an older one', () => {
    const version = AGGREGATES.progress.schemaVersion;
    const load = (state: unknown) =>
      upcastAggregate('progress', version, JSON.parse(JSON.stringify(state)), { heroId: HERO });
    expect(load(progress)).toEqual(progress);
    expect(load(emptyProgressState(HERO)).delves).toBeUndefined();
  });

  it('never reach the client: no record and no seed in the projection or in the events', () => {
    const { seed } = progress.delves.records[NORTH];
    const projected = AGGREGATES.progress.project(progress, { rngSeed: 'rng' }, 1);
    expect(projected).not.toHaveProperty('delves');
    expect(JSON.stringify(projected)).not.toContain(seed);
    const { delves, events } = enter(undefined);
    const closed = closeDelve(delves, delves.records[NORTH], {
      heroId: HERO,
      dayId: 1,
      reason: 'DEATH',
    });
    expect(JSON.stringify([...events, ...closed.events])).not.toContain(seed);
    expect(progress.delves.records[NORTH].seed).toBe(seed);
  });
});
