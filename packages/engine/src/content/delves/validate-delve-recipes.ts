import { runBoardPipeline, type PipelineBoard } from '../../boards/pipeline/run-board-pipeline';
import {
  DELVE_LEVEL_KINDS,
  delveLevelBoard,
  delveLevelRecipeId,
  type DelveLevelKind,
} from '../../delves/delve-levels';
import { HEXOBJECT_KEYS, type THexobjectKey } from '../../registry/hexobjects-registry';
import { placedSquads } from '../../squads/squad-state';
import { coordinateKey } from '../../utils/hex-utils';
import { BOARD_MODELS } from '../boards/models';
import type { BoardRecipeInput } from '../boards/recipe-schema';
import { isSquadKey } from '../squad-keys';
import { DELVE_PROFILES, type DelveProfile } from '.';
import { GameBoards } from '../../world/game-boards';
import { coveredOrTopTokenOn, tokenIdOn, tokenOn } from '../../world/token-commands';

const { CAVE_EXIT, CHEST, DELVE_DESCENT, DELVE_EXIT_PORTAL } = HEXOBJECT_KEYS;

const ONWARD = {
  entry: { key: DELVE_DESCENT, hidden: true },
  cave: { key: DELVE_DESCENT, hidden: false },
  boss: { key: DELVE_EXIT_PORTAL, hidden: true },
} as const;

function hasReachableObject(board: PipelineBoard, key: THexobjectKey, hidden = false): boolean {
  const matches = board.map.tiles.filter(
    (tile) => coveredOrTopTokenOn(board.map, tile)?.hexobjectKey === key,
  );
  return (
    matches.length === 1 &&
    (tokenIdOn(board.map, matches[0], 'COVERED') !== null) === hidden &&
    board.measures?.stepsToObject[key] != null
  );
}

function generatedRoleProblem(
  board: PipelineBoard,
  kind: DelveLevelKind,
  profile: DelveProfile,
): string | undefined {
  const { key, hidden } = ONWARD[kind];
  if (!hasReachableObject(board, CAVE_EXIT)) return 'must build exactly one reachable way up';
  if (!hasReachableObject(board, key, hidden)) return `must build exactly one reachable ${key}`;

  const squads = placedSquads(board.map);
  if (kind === 'entry') {
    if (
      squads.length ||
      board.map.tiles.some((tile) => tokenOn(board.map, tile)?.hexobjectKey === CHEST)
    )
      return 'must start without squads or chests';
  }
  const bosses = squads.filter(({ squad }) => squad.hexobjectKey === profile.boss.squad);
  if (kind === 'cave' && bosses.length) return 'must have no boss squad';
  if (kind === 'boss') {
    const deep = new Set(
      board.regions
        .filter(({ role }) => role === 'deep')
        .flatMap(({ cells }) => cells.map(coordinateKey)),
    );
    if (
      bosses.length !== 1 ||
      !deep.has(coordinateKey(bosses[0].tile.coordinates)) ||
      board.measures?.stepsToObject[profile.boss.squad] == null
    )
      return 'must build the profile boss in a reachable deep room';
  }
  if (kind !== 'entry') {
    const expected = profile.squads.map(({ squad }) => squad);
    if (kind === 'boss') expected.push(profile.boss.squad);
    const placed = squads.map(({ squad }) => squad.hexobjectKey).sort();
    if (placed.join(',') !== expected.sort().join(','))
      return 'must build the configured squad roster';
  }
  return undefined;
}

function roleProblem(
  { recipe, params }: ReturnType<typeof delveLevelBoard>,
  kind: DelveLevelKind,
  profile: DelveProfile,
): string | undefined {
  if (recipe.kind !== 'generated') return 'must be generated';
  const gates = recipe.stages.gates ?? [];
  if (recipe.entryObject !== CAVE_EXIT || gates.filter(({ kind }) => kind === 'entry').length !== 1)
    return 'needs exactly one entry gate using cave-exit';
  const descents = gates.filter(({ kind }) => kind === 'descent');
  const { key, hidden } = ONWARD[kind];
  if (
    descents.length !== 1 ||
    (descents[0].hexobject ?? DELVE_DESCENT) !== key ||
    (descents[0].hidden ?? false) !== hidden
  )
    return `needs a ${hidden ? 'hidden' : 'visible'} ${key}`;
  const checks = new Set(recipe.stages.checks?.map(({ kind }) => kind));
  if (!checks.has('required') || !checks.has('reachable'))
    return 'needs the required and reachable checks';
  if (kind === 'boss' && !isSquadKey(profile.boss.squad)) return undefined;
  if (kind !== 'entry' && profile.squads.some(({ squad }) => !isSquadKey(squad))) return undefined;

  const board = runBoardPipeline(recipe, {
    boardId: recipe.id,
    seed: recipe.fallbackSeed ?? 'delve-recipe-validation',
    params,
    game: new GameBoards(),
  });
  return generatedRoleProblem(board, kind, profile);
}

export function delveRecipeProblems(
  profile: DelveProfile,
  models: Readonly<Record<string, BoardRecipeInput>> = BOARD_MODELS,
  onlyRecipeId?: string,
): string[] {
  return DELVE_LEVEL_KINDS.flatMap((kind) => {
    const id = delveLevelRecipeId(profile, kind);
    if (onlyRecipeId !== undefined && onlyRecipeId !== id) return [];
    if (!Object.hasOwn(models, id)) return [`unknown recipe "${id}"`];
    const level = delveLevelBoard(profile, kind, models);
    if (level.recipe.dimension !== profile.dimension)
      return [`recipe "${id}" belongs to ${level.recipe.dimension}, not to ${profile.dimension}`];
    try {
      const problem = roleProblem(level, kind, profile);
      return problem ? [`recipe "${id}" for ${kind} ${problem}`] : [];
    } catch (error) {
      return [
        `recipe "${id}" for ${kind}: ${error instanceof Error ? error.message : String(error)}`,
      ];
    }
  });
}

export function delveRecipeReplacementProblems(recipe: BoardRecipeInput): string[] {
  const models = { ...BOARD_MODELS, [recipe.id]: recipe };
  return DELVE_PROFILES.flatMap((profile) =>
    delveRecipeProblems(profile, models, recipe.id).map(
      (problem) => `[delve ${profile.id}] ${problem}`,
    ),
  );
}
