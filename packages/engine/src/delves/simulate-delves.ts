import { EHexobjectGroup } from '../abstraction/hexobject-abstraction';
import {
  MAX_ATTEMPTS,
  runBoardPipeline,
  type PipelineBoard,
} from '../boards/pipeline/run-board-pipeline';
import { delveProfileOf, type DelveProfile } from '../content/delves';
import { KNOWLEDGE_RULES } from '../knowledge/math';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { placedSquads } from '../squads/squad-state';
import {
  DELVE_LEVEL_KINDS,
  delveLevelBoard,
  delveLevelSeed,
  planDelveLevels,
  type DelveLevelKind,
} from './delve-levels';
import { delveEntranceId, delveSeed } from './delve-record';
import {
  measureDelveRetreat,
  measureDelveRetreats,
  type DelveSimulationEntrance,
} from './delve-retreat-budget';
import { budgetObject, measureDelveLegs, type DelveLegCost } from './delve-will-budget';
import { measureDelveEntry } from './measure-delve-entry';
import { GameBoards } from '../world/game-boards';
import { tokenOn } from '../world/token-commands';

const { CHEST, DELVE_DESCENT } = HEXOBJECT_KEYS;
const NOVICE_TARGET = 0.8;

export interface Distribution {
  min: number;
  mean: number;
  median: number;
  p90: number;
  max: number;
}

function distribution(values: readonly number[]): Distribution | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const percentile = (share: number) => sorted[Math.ceil(sorted.length * share) - 1];
  return {
    min: sorted[0],
    mean: sorted.reduce((sum, value) => sum + value, 0) / sorted.length,
    median: percentile(0.5),
    p90: percentile(0.9),
    max: sorted[sorted.length - 1],
  };
}

interface LevelSample {
  kind: DelveLevelKind;
  steps: number;
  will: number;
  squads: number;
  chest: boolean;
  guarded: boolean;
  key: boolean;
  attempts: number;
  fallback: boolean;
}

function collectLevel(
  built: PipelineBoard,
  kind: DelveLevelKind,
  choices: readonly DelveLegCost[],
): LevelSample {
  const { map, descriptor } = built;
  if (descriptor.kind !== 'RECIPE') throw new Error(`Expected a generated ${kind} delve level`);
  const worst = choices.reduce<DelveLegCost | null>((best, next) => {
    if (!best || next.will > best.will || (next.will === best.will && next.steps > best.steps))
      return next;
    return best;
  }, null);
  if (!worst) throw new Error(`No arrival route on ${kind} seed ${descriptor.seed}`);
  const groups = placedSquads(map);
  const caveChest =
    kind === 'cave'
      ? (map.tiles
          .map((tile) => tokenOn(map, tile))
          .find((token) => token?.hexobjectKey === CHEST) ?? null)
      : null;
  const descent = kind === 'cave' ? tokenOn(map, budgetObject(map, DELVE_DESCENT)) : null;
  return {
    kind,
    steps: worst.steps,
    will: worst.will,
    squads: groups.length,
    chest: !!caveChest,
    guarded: !!caveChest && groups.some(({ squad }) => squad.creature.guards === caveChest.id),
    key: descent?.groupType === EHexobjectGroup.CONSTRUCTION && !!descent.construction.isLocked,
    attempts: descriptor.attempt + 1,
    fallback: descriptor.attempt === MAX_ATTEMPTS,
  };
}

function simulateOne(
  profile: DelveProfile,
  seed: string,
  { will: retreatWill, entryWill }: ReturnType<typeof measureDelveRetreat>,
) {
  const build = (kind: DelveLevelKind, index: number) => {
    const { recipe, params } = delveLevelBoard(profile, kind);
    return runBoardPipeline(recipe, {
      boardId: `simulation:${index}`,
      seed: delveLevelSeed(seed, index),
      params,
      game: new GameBoards(),
    });
  };
  const entry = build('entry', 0);
  const { legs, noviceCompletes, noviceWill } = measureDelveEntry(
    entry,
    profile,
    seed,
    retreatWill,
  );
  const levels = [collectLevel(entry, 'entry', legs)];
  for (const { index, kind } of planDelveLevels(profile, seed).slice(1)) {
    const board = build(kind, index);
    const boss = kind === 'boss' ? profile.boss.squad : undefined;
    levels.push(
      collectLevel(board, kind, measureDelveLegs(board.map, boss ?? DELVE_DESCENT, boss)),
    );
  }
  const totalWill = levels.reduce((will, level) => will + level.will, entryWill);
  return { levels, totalWill, noviceCompletes, noviceWill };
}

function summarizeLevels(levels: LevelSample[]) {
  return {
    boards: levels.length,
    squads: distribution(levels.map(({ squads }) => squads)),
    steps: distribution(levels.map(({ steps }) => steps)),
    will: distribution(levels.map(({ will }) => will)),
    attempts: distribution(levels.map(({ attempts }) => attempts)),
    fallbacks: levels.filter(({ fallback }) => fallback).length,
  };
}

function treasureStats(levels: LevelSample[], samples: ReturnType<typeof simulateOne>[]) {
  const caves = levels.filter(({ kind }) => kind === 'cave');
  return {
    caveLevels: caves.length,
    chests: caves.filter(({ chest }) => chest).length,
    guardedChests: caves.filter(({ guarded }) => guarded).length,
    keys: caves.filter(({ key }) => key).length,
    delvesWithGuardedChest: samples.filter(({ levels }) => levels.some(({ guarded }) => guarded))
      .length,
    delvesWithKey: samples.filter(({ levels }) => levels.some(({ key }) => key)).length,
  };
}

function levelCounts(samples: ReturnType<typeof simulateOne>[]) {
  const counts = new Map<number, number>();
  for (const { levels } of samples) counts.set(levels.length, (counts.get(levels.length) ?? 0) + 1);
  return [...counts].sort(([a], [b]) => a - b).map(([levels, delves]) => ({ levels, delves }));
}

export function simulateDelves(
  input: string | DelveProfile,
  {
    seeds = 500,
    seed = 'delve-calibration',
    entrance,
  }: { seeds?: number; seed?: string; entrance?: DelveSimulationEntrance } = {},
) {
  if (!Number.isSafeInteger(seeds) || seeds < 1) throw new Error('Expected a positive seed count');
  const profile = typeof input === 'string' ? delveProfileOf(input) : input;
  const profileId = profile.id;
  const entrances = entrance ? [measureDelveRetreat(entrance)] : measureDelveRetreats(profileId);
  if (!entrances.length || entrances.some((spot) => spot.profileId !== profileId))
    throw new Error(`No matching drawn entrance for ${profileId}`);
  const samples = Array.from({ length: seeds }, (_, index) => {
    const entrance = entrances[index % entrances.length];
    const opened = delveSeed(
      seed,
      'simulator',
      delveEntranceId(entrance.locationKey, entrance.hex),
      index + 1,
    );
    return simulateOne(profile, opened, entrance);
  });
  const levels = samples.flatMap((sample) => sample.levels);
  const totalWill = distribution(samples.map((sample) => sample.totalWill))!;
  const [min, max] = profile.willTarget;
  const largestLeg = levels.reduce((will, level) => Math.max(will, level.will), 0);
  const completed = samples.filter(({ noviceCompletes }) => noviceCompletes).length;
  return {
    profileId,
    seeds,
    levelCounts: levelCounts(samples),
    levels: DELVE_LEVEL_KINDS.map((kind) => ({
      kind,
      ...summarizeLevels(levels.filter((level) => level.kind === kind)),
    })),
    treasure: treasureStats(levels, samples),
    totalWill,
    novice: {
      budget: KNOWLEDGE_RULES.startingWill,
      completed,
      share: completed / seeds,
      target: NOVICE_TARGET,
      roundTripWill: distribution(samples.map(({ noviceWill }) => noviceWill))!,
    },
    current: {
      recommendedCapacity: profile.recommendedCapacity,
      willTarget: [min, max] as const,
      withinTarget: samples.filter(({ totalWill }) => totalWill >= min && totalWill <= max).length,
    },
    proposal: {
      recommendedCapacity: Math.min(
        KNOWLEDGE_RULES.maxCapacity,
        Math.ceil(Math.max(totalWill.p90, largestLeg) / 10) * 10,
      ),
      willTarget: [
        Math.max(1, Math.floor(totalWill.min / 5) * 5),
        Math.ceil(totalWill.max / 5) * 5,
      ] as const,
    },
  };
}

export type DelveSimulation = ReturnType<typeof simulateDelves>;
