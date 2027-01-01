import type { BoardRecipe, BoardRecipeInput } from '../../content/boards/recipe-schema';
import type { IHexCoordinates } from '../../map/interfaces/hex-tile-config-interface';
import type HexMapModel from '../../map/models/hex-map-model';
import type { BoardPlan, BoardRegion, RegionLink } from '../../board-creator/board-plan';
import type { BoardTrace } from '../../board-creator/board-trace';
import { createBoardPlan } from '../../board-creator/create-board-plan';
import { attemptSeed } from '../../boards/board-seed';
import type { BoardDescriptor } from '../../boards/board-descriptors';
import { hashStaticDrawing } from '../drawing-hash';
import { parseCoordinateKey } from '../../utils/hex-utils';
import { assembleHexMapModel } from '../../boards/hex-map-assembly';
import { prepareBoardRecipe, type PreparedBoardRecipe } from './prepare-board-recipe';
import type { BoardAttempt, BoardGeneration } from './generation-diagnostics';

export const MAX_ATTEMPTS = 12;
export const BOARD_PIPELINE_VERSION = 3;

export interface RunBoardPipelineInput {
  boardId: string;
  mapId: string;
  seed: string;
  params?: Record<string, unknown>;
  pipelineVersion?: number;
}

export interface PipelineBoard {
  map: HexMapModel;
  descriptor: BoardDescriptor;
  generation?: Omit<BoardGeneration, 'hash'>;
  trace: BoardTrace;
  regions: BoardRegion[];
  links: RegionLink[];
  border: IHexCoordinates[];
  doorway?: IHexCoordinates;
}

export class BoardPipelineError extends Error {
  constructor(
    recipeId: string,
    readonly attempts: readonly BoardAttempt[],
  ) {
    const last = attempts.at(-1);
    const reason = last?.outcome === 'rejected' ? last.reason : '';
    super(`recipe "${recipeId}": every attempt failed (${reason})`);
    this.name = 'BoardPipelineError';
  }
}

function drawingHashOf({ stages }: BoardRecipe): string | undefined {
  const drawn = stages.form.find(({ kind }) => kind === 'drawing');
  return drawn && hashStaticDrawing(drawn.drawing as object);
}

function describeBoard(
  recipe: BoardRecipe,
  seed: string,
  attempt: number,
  params: Record<string, unknown>,
): BoardDescriptor {
  if (recipe.kind === 'static')
    return { kind: 'STATIC', id: recipe.id, drawingHash: drawingHashOf(recipe) };
  return {
    kind: 'RECIPE',
    recipeId: recipe.id,
    version: generatedVersion(recipe),
    seed,
    params,
    attempt,
  };
}

function generatedVersion(recipe: BoardRecipe): number {
  if (recipe.version === undefined) throw new Error(`recipe "${recipe.id}" has no version`);
  return recipe.version;
}

function finalize(
  recipe: BoardRecipe,
  { cellMap, trace, regions, links, border, doorway }: BoardPlan,
  { boardId, mapId, seed, params = {} }: RunBoardPipelineInput,
  pipelineVersion: number,
  attempts: BoardAttempt[],
): PipelineBoard {
  return {
    map: assembleHexMapModel({
      boardId,
      mapId,
      cells: cellMap.entries(),
    }),
    descriptor: describeBoard(recipe, seed, attempts.length - 1, params),
    ...(recipe.kind === 'static'
      ? {}
      : {
          generation: {
            recipeId: recipe.id,
            recipeVersion: generatedVersion(recipe),
            pipelineVersion,
            tracedCells: trace.cellCount,
            attempts,
          },
        }),
    trace,
    regions,
    links,
    border: [...border].map(parseCoordinateKey),
    ...(doorway ? { doorway } : {}),
  };
}

function runPreparedBoard(
  { recipe, steps }: PreparedBoardRecipe,
  input: RunBoardPipelineInput,
  pipelineVersion: number,
): PipelineBoard {
  const regularAttempts = recipe.kind === 'static' ? 1 : MAX_ATTEMPTS;
  const attempts: BoardAttempt[] = [];
  for (let attempt = 0; attempt <= regularAttempts; attempt += 1) {
    const fallback = attempt === regularAttempts;
    const seed = fallback ? recipe.fallbackSeed : attemptSeed(input.seed, attempt);
    if (seed === undefined) break;
    const result = createBoardPlan({ frame: recipe.frame, steps, seed });
    if (result.ok) {
      attempts.push({ attempt, fallback, outcome: 'accepted' });
      return finalize(recipe, result.plan, input, pipelineVersion, attempts);
    }
    const { check, code, reason } = result;
    attempts.push({ attempt, fallback, outcome: 'rejected', check, code, reason });
  }
  throw new BoardPipelineError(recipe.id, attempts);
}

const SUPPORTED_PIPELINE_VERSIONS: readonly number[] = [1, 2, BOARD_PIPELINE_VERSION];

export function prepareBoardPipeline(
  recipe: BoardRecipeInput,
  version: number,
): PreparedBoardRecipe {
  if (!SUPPORTED_PIPELINE_VERSIONS.includes(version))
    throw new Error(`Unsupported board pipeline version ${version}`);
  return prepareBoardRecipe(recipe, version >= 3);
}

export function runBoardPipeline(
  recipe: BoardRecipeInput,
  input: RunBoardPipelineInput,
): PipelineBoard {
  const version = input.pipelineVersion ?? BOARD_PIPELINE_VERSION;
  return runPreparedBoard(prepareBoardPipeline(recipe, version), input, version);
}
