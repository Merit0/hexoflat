import { afterEach, describe, expect, it } from 'vitest';
import { DELVE_ENTRY_MODEL } from '../content/boards/models/delve-entry';
import { BOARD_MODELS } from '../content/boards/models';
import { DELVE_PROFILES, DELVE_TABLE_RULES } from '../content/delves';
import { emptyProgressState } from '../aggregates/progress-state';
import { AGGREGATES, upcastAggregate } from '../aggregates/registry';
import { trackGameDay } from '../game-day/game-day';
import { GAME_DAY_RULES } from '../content/game-day.content';
import { KNOWLEDGE_RULES } from '../knowledge/math';
import { createDelveWorld } from '../world/delve-world';
import { serializeWorld, worldDropContext } from '../world/server-world';
import { BOARD_PIPELINE_VERSION, runBoardPipeline } from '../boards/pipeline/run-board-pipeline';
import {
  closeDelve,
  currentLevelOf,
  delveSeed,
  delveStatus,
  delvesStateSchema,
  emptyDelves,
  enterDelveLevel,
  freeDueDelves,
  openDelve,
  openDelveLevels,
} from './delve-record';
import { delveLevelBoard, delveLevelSeed, planDelveLevels } from './delve-levels';
import { HERO, NORTH, PROFILE, SECRET, WEST, enter, types } from './delve-test-setup';
import { NO_GEAR } from '../map/hero-fog-test-setup';
import { testGame } from '../world/game-boards-test-setup';

describe('REQ-DELVE-005 the cooldown', () => {
  function closedOnDay(dayId: number) {
    const { delves } = enter(undefined);
    return closeDelve(delves, delves.records[NORTH], { heroId: HERO, dayId, reason: 'DEATH' })
      .delves;
  }

  it('REQ-DELVE-005 CLOSED refuses until closedUntilDay; then the entrance is FREE with a new seed', () => {
    const delves = closedOnDay(7);
    const old = delves.records[NORTH];
    expect(delveStatus(delves, NORTH, 7)).toBe('CLOSED');
    expect(delveStatus(delves, NORTH, 8)).toBe('FREE');
    const out = enter(delves, NORTH, { dayId: 8 });
    expect(types(out)).toEqual(['DELVE_FREED', 'DELVE_OPENED', 'DELVE_LEVEL_BUILT']);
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
  it('REQ-DELVE-006 500 seeds: the same seed, profile and version give the same levels and the same boards', () => {
    for (let n = 1; n <= 500; n += 1) {
      const profile = DELVE_PROFILES[n % DELVE_PROFILES.length];
      const input = { heroId: HERO, entranceId: NORTH, secret: `secret-${n}`, profile };
      const [first, second] = [0, 1].map(() => openDelve(emptyDelves(), input).record);
      expect(second).toEqual(first);
      expect(planDelveLevels(profile, first.seed)).toEqual(
        first.levels.map(({ index, kind }) => ({ index, kind })),
      );
      for (const { index, kind } of first.levels) {
        const { recipe, params } = delveLevelBoard(profile, kind);
        const seed = delveLevelSeed(first.seed, index);
        const [board, again] = [0, 1].map(() =>
          runBoardPipeline(recipe, { boardId: recipe.id, seed, params, game: testGame() }),
        );
        expect(JSON.stringify(again.map.toJSON())).toBe(JSON.stringify(board.map.toJSON()));
        expect(again.descriptor).toEqual(board.descriptor);
      }
    }
  }, 120_000);

  it('REQ-DELVE-006 the built level is the same too, with its chests and drop context', () => {
    for (const profile of DELVE_PROFILES) {
      const opened = openDelve(emptyDelves(), {
        heroId: HERO,
        entranceId: NORTH,
        secret: SECRET,
        profile,
      });
      let { delves, record } = opened;
      for (const { index, kind } of opened.record.levels) {
        if (index > 0)
          ({ delves, record } = enterDelveLevel(delves, record, { heroId: HERO, index }));
        const level = record;
        const [first, second] = [0, 1].map(() =>
          createDelveWorld(level, HERO, NO_GEAR, testGame()),
        );
        expect(JSON.stringify(serializeWorld(second))).toBe(JSON.stringify(serializeWorld(first)));
        expect(worldDropContext(first).mapTier).toBe(profile.tier);
        expect(first.mapId).toBe(currentLevelOf(record).mapId);
        const { recipe, params } = delveLevelBoard(profile, kind);
        expect(first.descriptor).toMatchObject({ recipeId: recipe.id, params });
      }
      const mapIds = record.levels.map(({ mapId }) => mapId);
      expect(new Set(mapIds).size).toBe(record.levels.length);
      expect(mapIds).not.toContain(undefined);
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
      mapIds.add(currentLevelOf(opened.record).mapId);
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

describe('REQ-DELVE-007 the number of caves', () => {
  it.each(DELVE_PROFILES.map((profile) => [profile.id, profile] as const))(
    'REQ-DELVE-007 %s: 500 seeds stay inside caveLevels and reach both ends',
    (_id, profile) => {
      const seen = new Set<number>();
      for (let n = 0; n < 500; n += 1) {
        const levels = planDelveLevels(profile, `caves-${n}`);
        const kinds = levels.map(({ kind }) => kind);
        const caves = kinds.slice(1, -1);
        seen.add(caves.length);
        expect(kinds[0]).toBe('entry');
        expect(kinds.at(-1)).toBe('boss');
        expect(new Set(caves).size).toBeLessThanOrEqual(1);
        expect(caves.every((kind) => kind === 'cave')).toBe(true);
        expect(levels.map(({ index }) => index)).toEqual(levels.map((_level, index) => index));
      }
      const [min, max] = profile.caveLevels;
      expect(Math.min(...seen)).toBe(min);
      expect(Math.max(...seen)).toBe(max);
    },
  );
});

describe('the recipe version', () => {
  afterEach(() => {
    BOARD_MODELS['delve-entry'] = DELVE_ENTRY_MODEL;
  });

  it('a built level is never rebuilt after the recipe version changes; a new delve uses it', () => {
    const { delves } = enter(undefined);
    const version = DELVE_ENTRY_MODEL.version + 1;
    BOARD_MODELS['delve-entry'] = { ...DELVE_ENTRY_MODEL, version };
    const again = enter(delves);
    expect(again.entered?.fresh).toBe(false);
    expect(again.delves.records[NORTH].levels[0].recipeVersion).toBe(DELVE_ENTRY_MODEL.version);
    const other = enter(delves, WEST);
    expect(other.entered?.record.levels[0].recipeVersion).toBe(version);
    expect(
      createDelveWorld(other.entered!.record, HERO, NO_GEAR, testGame()).descriptor,
    ).toMatchObject({
      version,
    });
  });

  it('REQ-DELVE-006 builds a pending level using the recipe and parameters from opening', () => {
    const profile = { ...PROFILE, caveLevels: [1, 1] as [number, number], tier: 2 as const };
    const model = BOARD_MODELS[profile.caveRecipe];
    const input = { heroId: HERO, secret: SECRET, profile };
    const opened = openDelve(emptyDelves(), { ...input, entranceId: NORTH });
    expect(opened.record.levels[1].mapId).toBeUndefined();
    expect(opened.record.levels[1].recipeVersion).toBe(model.version);
    const progress = { ...emptyProgressState(HERO), delves: opened.delves };
    const saved = upcastAggregate(
      'progress',
      AGGREGATES.progress.schemaVersion,
      JSON.parse(JSON.stringify(progress)),
      {
        heroId: HERO,
      },
    ).delves!;

    try {
      const background = '/hex-assets/board-hexes/grass-hex.png';
      BOARD_MODELS[profile.caveRecipe] = { ...model, version: model.version! + 1, background };
      const old = enterDelveLevel(saved, saved.records[NORTH], { heroId: HERO, index: 1 });
      const fresh = openDelve(saved, {
        ...input,
        entranceId: WEST,
        profile: { ...profile, tier: 1 },
      });
      const next = enterDelveLevel(fresh.delves, fresh.record, { heroId: HERO, index: 1 });
      for (const [record, recipe, tier] of [
        [old.record, model, 2],
        [next.record, BOARD_MODELS[profile.caveRecipe], 1],
      ] as const) {
        expect(currentLevelOf(record).recipeVersion).toBe(recipe.version);
        const world = createDelveWorld(record, HERO, NO_GEAR, testGame());
        expect(world.descriptor).toMatchObject({ version: recipe.version, params: { tier } });
        expect(world.map.tiles[0].hexBackgroundImagePath).toBe(recipe.background);
      }
    } finally {
      BOARD_MODELS[profile.caveRecipe] = model;
    }
  });
});

describe('a delve saved before levels (D2)', () => {
  it('keeps its one cave level and loads without a change', () => {
    const { delves } = enter(undefined);
    const record = delves.records[NORTH];
    const levels = [{ index: 0, kind: 'cave' as const, mapId: 'old-cave', recipeVersion: 1 }];
    const old = { ...delves, records: { [NORTH]: { ...record, levels, generation: undefined } } };
    expect(delvesStateSchema.parse(old)).toEqual(old);
    const again = enter(old);
    expect(again.entered).toMatchObject({ fresh: false, record: { levels } });
    expect(openDelveLevels(old)).toEqual({ [NORTH]: ['old-cave'] });
  });
});

it('REQ-DELVE-008 loads an older save and pins only its remaining levels on first build', () => {
  const profile = { ...PROFILE, caveLevels: [1, 1] as [number, number] };
  const { record, delves } = openDelve(emptyDelves(), {
    heroId: HERO,
    entranceId: NORTH,
    secret: SECRET,
    profile,
  });
  const levels = [
    { ...record.levels[0], recipeVersion: 1 },
    ...record.levels.slice(1).map(({ index, kind }) => ({ index, kind })),
  ];
  const legacy = { ...record, levels, generation: undefined };
  const progress = {
    ...emptyProgressState(HERO),
    delves: { ...delves, records: { [NORTH]: legacy } },
  };
  const saved = upcastAggregate(
    'progress',
    AGGREGATES.progress.schemaVersion,
    JSON.parse(JSON.stringify(progress)),
    { heroId: HERO },
  ).delves!;
  const reentered = enter(saved).entered!;
  expect(reentered.fresh).toBe(false);
  expect(reentered.record).toMatchObject({ levels });
  expect(reentered.record.generation).toBeUndefined();
  const down = enterDelveLevel(saved, reentered.record, { heroId: HERO, index: 1 });
  expect(down.record.generation?.pipelineVersion).toBe(BOARD_PIPELINE_VERSION);
  expect(down.record.levels[0]).toEqual(levels[0]);
  expect(down.record.levels[2].mapId).toBeUndefined();
  expect(down.record.levels[2].recipeVersion).toBe(
    down.record.generation?.boards.boss.recipe.version,
  );
});

it('REQ-DELVE-006 installs the entry puzzle pinned when the delve opened', () => {
  const { record } = openDelve(emptyDelves(), {
    heroId: HERO,
    entranceId: NORTH,
    secret: SECRET,
    profile: { ...PROFILE, entryPuzzle: { ...PROFILE.entryPuzzle, hintSteps: 4 } },
  });
  const world = createDelveWorld(record, HERO, NO_GEAR, testGame());
  expect(world.entryPuzzle).toMatchObject({ kind: 'secret-path', hintSteps: 4 });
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
