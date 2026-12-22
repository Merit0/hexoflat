import { hideCells, exploreBoard } from './exploration-test-setup';
import { heroCellOf } from './hero-presence';
import { reloadedWorld } from './saved-board-test-setup';
import { describe, expect, it } from 'vitest';
import { contentKey } from '../content/content-keys';
import { AGGREGATES, readAggregate } from '../aggregates/registry';
import { emptyProgressState } from '../aggregates/progress-state';
import { DELVE_PROFILES } from '../content/delves';
import { GAME_DAY_RULES } from '../content/game-day.content';
import { putObject, runOf, snapshotOf } from '../chests/chest-test-setup';
import { EHexActionType } from '../enums/hex-action-type';
import { effortChallengeView } from '../effort/effort-state';
import { trackGameDay } from '../game-day/game-day';
import { travelStepBudget } from '../knowledge/math';
import { AMBUSH } from './engagement-test-setup';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import type { LocationKey } from '../registry/location-key';
import { coordinateKey, getHexNeighbors, hexDistance } from '../utils/hex-utils';
import { answerEffortStep, requestEffortStep, type TEffortRefusal } from './effort-world';
import { travelWorld } from './travel';
import { actWorld, stepWorld, type WorldOutcome, type WorldRun } from './world-commands';
import { NO_GEAR } from './hero-sight-test-setup';
import type { CellGeometry } from '../map/models/hex-tile-model';
import { testBoard, testGame } from './game-boards-test-setup';
import { tokenIdOn, tokenOn } from './token-commands';
import { createServerWorld, takeHeroAway, teleportHero } from './hero-presence-test-setup';
import { PLAIN_WALK } from './world-walk-test-setup';

const HERO = 'hero-1';
const SECRET = 'secret-of-the-server';
const START = { columnIndex: 2, rowIndex: 2 };
const TARGET = { columnIndex: 3, rowIndex: 2 };

function watched(run: WorldRun) {
  putObject(run.world, { columnIndex: 4, rowIndex: 2 }, contentKey('archer-watch'));
  return run;
}

function scene(will = 0, locationKey: LocationKey = 'silesia', ...drawn: CellGeometry[]): WorldRun {
  const world = createServerWorld(locationKey, 'effort-map', SECRET, HERO, NO_GEAR, testGame());
  world.map = testBoard({ id: 'effort-map', width: 7, height: 7, background: 'ground.png', drawn });
  exploreBoard(world.map);
  teleportHero(world, { ...START });
  const run = runOf(world, { progress: emptyProgressState(HERO) });
  run.progress.knowledge.current = will;
  return run;
}

function applied(outcome: WorldOutcome) {
  if (!outcome.ok) throw new Error(outcome.code);
  return outcome;
}

function after(run: WorldRun, outcome: WorldOutcome): WorldRun {
  const { world, progress, inventory } = applied(outcome);
  return { ...run, world, progress, inventory };
}

function asked(run: WorldRun, target = TARGET): WorldRun {
  return after(run, requestEffortStep(run, target));
}

function openOf(run: WorldRun) {
  return run.progress.effort!.open!;
}

function correct(run: WorldRun) {
  const { challengeId, answer } = openOf(run);
  return answerEffortStep(run, { challengeId, answer }, PLAIN_WALK);
}

function wrong(run: WorldRun) {
  const { challengeId, answer } = openOf(run);
  return answerEffortStep(run, { challengeId, answer: answer + 1 }, PLAIN_WALK);
}

const types = ({ events }: { events: { type: string }[] }) => events.map(({ type }) => type);

function expectRefused(run: WorldRun, act: () => WorldOutcome, reason: TEffortRefusal) {
  const before = structuredClone(run.progress);
  const map = snapshotOf(run.world);
  expect(act()).toMatchObject({
    ok: false,
    code: reason,
    events: [{ type: 'EFFORT_STEP_REJECTED', payload: { heroId: HERO, reason } }],
  });
  expect(run.progress).toEqual(before);
  expect(snapshotOf(run.world)).toBe(map);
}

describe('REQ-DELVE-020 an effort step in the world', () => {
  it('REQ-DELVE-020 a request issues a question and moves nobody', () => {
    const run = scene();
    const out = applied(requestEffortStep(run, TARGET));
    expect(types(out)).toEqual(['EFFORT_CHALLENGE_ISSUED']);
    expect(heroCellOf(out.world)).toEqual(START);
    expect(out.events[0].payload).toEqual({
      heroId: HERO,
      ...effortChallengeView(out.progress.effort!.open!),
    });
  });

  it('REQ-DELVE-020 a correct answer moves the hero one hex for 0 Will', () => {
    const out = applied(correct(asked(scene())));
    expect(types(out)).toEqual(['HERO_MOVED']);
    expect(out.events[0].payload).toMatchObject({ heroId: HERO, path: [START, TARGET] });
    expect(heroCellOf(out.world)).toEqual(TARGET);
    expect(out.progress).toMatchObject({
      steps: 1,
      paidSteps: 0,
      presence: { mapId: 'effort-map', coordinates: TARGET },
      knowledge: { current: 0, revision: 0 },
      effort: { issued: 1, open: null },
    });
  });

  it('REQ-DELVE-020 a wrong answer moves nobody and issues a new challenge', () => {
    const run = asked(scene());
    const first = openOf(run);
    const out = applied(wrong(run));
    expect(types(out)).toEqual(['EFFORT_ANSWER_WRONG', 'EFFORT_CHALLENGE_ISSUED']);
    expect(out.events[0].payload).toEqual({ heroId: HERO, challengeId: first.challengeId });
    expect(heroCellOf(out.world)).toEqual(START);
    expect(out.progress.steps).toBe(0);
    const second = out.progress.effort!.open!;
    expect(second.challengeId).not.toBe(first.challengeId);
    expect(second.target).toEqual(TARGET);
    expect([second.lhs, second.operation, second.rhs]).not.toEqual([
      first.lhs,
      first.operation,
      first.rhs,
    ]);
    expect(types(applied(correct(after(run, out))))).toEqual(['HERO_MOVED']);
  });

  it('REQ-DELVE-020 a new request replaces the open challenge', () => {
    const run = asked(scene());
    const first = openOf(run);
    const again = asked(run, { columnIndex: 1, rowIndex: 2 });
    expect(openOf(again).challengeId).not.toBe(first.challengeId);
    const stale = () => answerEffortStep(again, first, PLAIN_WALK);
    expectRefused(again, stale, 'EFFORT_CHALLENGE_NOT_FOUND');
    expect(heroCellOf(applied(correct(again)).world)).toEqual({ columnIndex: 1, rowIndex: 2 });
  });

  it('REQ-DELVE-020 the same answer sent twice moves the hero only once', () => {
    const run = asked(scene());
    const { challengeId, answer } = openOf(run);
    const moved = after(run, correct(run));
    expectRefused(
      moved,
      () => answerEffortStep(moved, { challengeId, answer }, PLAIN_WALK),
      'EFFORT_CHALLENGE_NOT_FOUND',
    );
    expect(moved.progress.steps).toBe(1);
  });
});

describe('REQ-DELVE-020 a refused effort step', () => {
  it.each([1, 50])('REQ-DELVE-020 is refused at %s Will', (will) => {
    const run = scene(will);
    expectRefused(run, () => requestEffortStep(run, TARGET), 'WILL_NOT_EMPTY');
    const open = asked(scene());
    open.progress.knowledge.current = will;
    expectRefused(open, () => correct(open), 'WILL_NOT_EMPTY');
  });

  it('REQ-DELVE-020 is refused in the camp', () => {
    const run = scene(0, 'camping');
    expectRefused(run, () => requestEffortStep(run, TARGET), 'IN_CAMPING');
  });

  it.each([
    { columnIndex: 4, rowIndex: 2 },
    { columnIndex: 2, rowIndex: 2 },
  ])('REQ-DELVE-020 is refused for a hex that is not beside the hero: %o', (target) => {
    const run = scene();
    expectRefused(run, () => requestEffortStep(run, target), 'INVALID_STEP');
  });

  it('REQ-DELVE-020 is refused for a solid, an impassable and a hidden hex', () => {
    const solid = scene();
    putObject(solid.world, TARGET, HEXOBJECT_KEYS.CHEST);
    const wall = scene(0, 'silesia', { coordinates: TARGET, cellType: 'water' });
    const hidden = scene();
    hideCells(hidden.world.map, TARGET);
    for (const run of [solid, wall, hidden])
      expectRefused(run, () => requestEffortStep(run, TARGET), 'BLOCKED');
  });

  it('REQ-DELVE-020 checks the target again when the answer comes', () => {
    const run = asked(scene());
    putObject(run.world, TARGET, HEXOBJECT_KEYS.CHEST);
    expectRefused(run, () => correct(run), 'BLOCKED');
    expectRefused(run, () => wrong(run), 'BLOCKED');
  });

  it('REQ-DELVE-020 a challenge of another hex or another map is not answered', () => {
    const moved = asked(scene());
    teleportHero(moved.world, { columnIndex: 3, rowIndex: 3 });
    expectRefused(moved, () => correct(moved), 'EFFORT_CHALLENGE_NOT_FOUND');
    const elsewhere = asked(scene());
    openOf(elsewhere).mapId = 'another-map';
    expectRefused(elsewhere, () => correct(elsewhere), 'EFFORT_CHALLENGE_NOT_FOUND');
    const never = scene();
    expectRefused(
      never,
      () => answerEffortStep(never, { challengeId: 'effort:hero-1:1', answer: 12 }, PLAIN_WALK),
      'EFFORT_CHALLENGE_NOT_FOUND',
    );
  });

  it('REQ-DELVE-020 without a hero hex or in an ambush nothing is issued', () => {
    const lost = scene();
    takeHeroAway(lost.world);
    expectRefused(lost, () => requestEffortStep(lost, TARGET), 'NO_POSITION');
    const fighting = scene();
    fighting.world.engagement = AMBUSH;
    expect(requestEffortStep(fighting, TARGET)).toMatchObject({ ok: false, code: 'BATTLE_OPEN' });
  });
});

describe('REQ-DELVE-020 an effort step beside a normal step', () => {
  it('REQ-DELVE-020 opens the same fog as a normal step', () => {
    const hide = (run: WorldRun) => {
      hideCells(
        run.world.map,
        ...run.world.map.cells
          .map(({ coordinates }) => coordinates)
          .filter((at) => hexDistance(at, START) > 1),
      );
      return run;
    };
    const paid = applied(stepWorld(hide(scene(1)), TARGET));
    const effort = applied(correct(asked(hide(scene()))));
    expect(types(effort)).toContain('FOG_REVEALED');
    expect(effort.events.find(({ type }) => type === 'FOG_REVEALED')).toEqual(
      paid.events.find(({ type }) => type === 'FOG_REVEALED'),
    );
  });

  it('REQ-DELVE-020 a watcher ambushes as on a normal step', () => {
    const paid = applied(stepWorld(watched(scene(1)), TARGET));
    const effort = applied(correct(asked(watched(scene()))));
    expect(types(effort)).toEqual(['HERO_MOVED', 'AMBUSH', 'BATTLE_REQUESTED']);
    expect(paid.world.engagement).not.toBeNull();
    expect(effort.world.engagement).toEqual(paid.world.engagement);
  });

  it('REQ-MOVE-20 an ambushed effort step reports AMBUSH', () => {
    const run = asked(watched(scene()));

    expect(correct(run)).toMatchObject({
      walk: { stopReason: 'AMBUSH', steps: [{ coordinates: TARGET, revealed: [] }] },
    });
  });

  it('REQ-MOVE-21 an effort step onto a connector reports MAP_CONNECTOR', () => {
    const to = { columnIndex: 0, rowIndex: 2 };
    const run = scene(0, 'silesia', { coordinates: to, mapConnector: 'W' });
    teleportHero(run.world, { columnIndex: 1, rowIndex: 2 });
    const steps = [{ coordinates: to, revealed: [] }];

    expect(correct(asked(run, to))).toMatchObject({ walk: { stopReason: 'MAP_CONNECTOR', steps } });
  });

  it('REQ-DELVE-020 effort steps do not count toward the Will of the game day', () => {
    const run = asked(scene());
    const spent = GAME_DAY_RULES.willSpent - 1;
    run.progress.day = {
      id: 3,
      startedAt: 1,
      willSpent: spent,
      questsCompleted: 0,
      caveTrips: 0,
    };
    const out = trackGameDay(run.progress, applied(correct(run)), 2_000);
    expect(out.progress.day).toEqual(run.progress.day);
    expect(types(out)).toEqual(['HERO_MOVED']);
  });

  it('REQ-DELVE-020 a long path stops when the Will is gone, then one hex per answer', () => {
    let run = scene(2);
    teleportHero(run.world, { columnIndex: 0, rowIndex: 2 });
    const paid = { willZone: 'paid' as const, combatActive: false };
    expect(travelStepBudget(5, run.progress.knowledge.current, paid)).toBe(2);
    const at = (columnIndex: number) => ({ columnIndex, rowIndex: 2 });
    run = after(run, stepWorld(run, at(1)));
    run = after(run, stepWorld(run, at(2)));
    expect(travelStepBudget(3, run.progress.knowledge.current, paid)).toBe(0);
    expect(stepWorld(run, at(3))).toMatchObject({ ok: false, code: 'INSUFFICIENT_WILL' });
    expectRefused(run, () => requestEffortStep(run, at(4)), 'INVALID_STEP');
    for (const column of [3, 4]) run = after(run, correct(asked(run, at(column))));
    expect(heroCellOf(run.world)).toEqual(at(4));
    expect(run.progress.knowledge.current).toBe(0);
  });
});

describe('REQ-DELVE-020 the rest of the game at zero Will', () => {
  function inDelve(): WorldRun {
    const world = createServerWorld('silesia', 'silesia-1', SECRET, HERO, NO_GEAR, testGame());
    const spot = getHexNeighbors(heroCellOf(world)!).find((hex) => {
      const tile = world.map.cells.find((t) => coordinateKey(t.coordinates) === coordinateKey(hex));
      return tile?.cellType === 'ground' && tokenIdOn(world.map, tile) === null;
    })!;
    const gate = putObject(world, spot, HEXOBJECT_KEYS.CAVE_ENTRANCE);
    const construction = (tokenOn(world.map, gate) as { construction?: object }).construction;
    (tokenOn(world.map, gate) as { construction?: object }).construction = {
      ...construction,
      delveProfileId: DELVE_PROFILES[0].id,
    };
    const run = runOf(world);
    const out = travelWorld(
      {
        ...run,
        loadStored: () => null,
        loadById: () => null,
        create: () => world,
        game: testGame(),
      },
      { kind: 'gate', coordinates: spot },
    );
    if (!out.ok) throw new Error(out.code);
    out.progress.knowledge.current = 0;
    return { ...run, world: out.destination, progress: out.progress };
  }

  it('REQ-DELVE-020 the hero walks a delve on correct answers and the delve stays open', () => {
    let run = inDelve();
    const seen = new Set([coordinateKey(heroCellOf(run.world)!)]);
    for (let n = 0; n < 12; n += 1) {
      const next = getHexNeighbors(heroCellOf(run.world)!).find(
        (hex) => !seen.has(coordinateKey(hex)) && requestEffortStep(run, hex).ok,
      );
      if (!next) break;
      seen.add(coordinateKey(next));
      run = after(run, correct(asked(run, next)));
      expect(heroCellOf(run.world)).toEqual(next);
    }
    expect(seen.size).toBeGreaterThan(5);
    expect(run.world.locationKey).toBe('cave');
    expect(Object.values(run.progress.delves!.records)[0].status).toBe('OPEN');
    expect(run.progress.knowledge.current).toBe(0);
  });

  it.each([
    ['ATTACK', HEXOBJECT_KEYS.SKELETON_PACK, EHexActionType.ATTACK],
    ['SCOUT', HEXOBJECT_KEYS.SKELETON_PACK, EHexActionType.SCOUT],
    ['OPEN', HEXOBJECT_KEYS.CHEST, EHexActionType.OPEN],
    ['ENTER', HEXOBJECT_KEYS.CAVE_ENTRANCE, EHexActionType.ENTER],
  ])('REQ-DELVE-020 %s still answers INSUFFICIENT_WILL', (_name, key, actionType) => {
    const run = asked(scene());
    putObject(run.world, TARGET, key);
    const before = structuredClone(run.progress);
    const out = actWorld(run, {
      heroId: HERO,
      coordinates: TARGET,
      actionType,
      toolKey: HEXOBJECT_KEYS.HAND,
      now: 1_000,
    });
    expect(out.ok).toBe(false);
    expect(out.events.find(({ type }) => type === 'WILL_REJECTED')?.payload).toMatchObject({
      reason: 'INSUFFICIENT_WILL',
    });
    expect(run.progress).toEqual(before);
  });

  it('REQ-DELVE-020 a plain step still answers INSUFFICIENT_WILL while a challenge is open', () => {
    const run = asked(scene());
    expect(stepWorld(run, TARGET)).toMatchObject({ ok: false, code: 'INSUFFICIENT_WILL' });
  });
});

describe('the stored challenge', () => {
  const project = (run: WorldRun) =>
    AGGREGATES.progress.project(run.progress, { rngSeed: 'rng' }, 1_000) as Record<string, unknown>;

  it('is projected as a question without the answer, and only while it can be answered', () => {
    const run = asked(scene());
    const projected = project(run);
    expect(projected.effortChallenge).toEqual(effortChallengeView(openOf(run)));
    expect(projected).not.toHaveProperty('effort');
    expect(JSON.stringify(projected)).not.toContain('"answer"');
    expect(AGGREGATES.progress.schema.safeParse(projected).success).toBe(false);

    const rich = structuredClone(run);
    rich.progress.knowledge.current = 5;
    const away = structuredClone(run);
    away.progress.presence!.coordinates = { columnIndex: 3, rowIndex: 3 };
    const travelled = structuredClone(run);
    travelled.progress.presence!.mapId = 'another-map';
    const moved = after(run, correct(run));
    for (const closed of [rich, away, travelled, moved, scene()])
      expect(project(closed)).not.toHaveProperty('effortChallenge');
  });

  it('survives a save and a reload', () => {
    const run = asked(scene(0, 'cave'));
    const version = AGGREGATES.progress.schemaVersion;
    const progress = readAggregate('progress', version, JSON.parse(JSON.stringify(run.progress)));
    const world = reloadedWorld(run.world);
    expect(heroCellOf(applied(correct({ ...run, progress, world })).world)).toEqual(TARGET);
  });

  it('is absent from fresh progress after reading it', () => {
    const old = emptyProgressState(HERO);
    expect(old).not.toHaveProperty('effort');
    expect(readAggregate('progress', AGGREGATES.progress.schemaVersion, old)).toEqual(old);
  });
});
