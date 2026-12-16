import { fogPolicyOf } from '../board-fog-policy';
import { assertDrawingDimension, boardPlacementViolation } from '../board-dimension';
import { deriveStream } from '../../utils/random-seeded';
import {
  STAGE_NAMES,
  type BoardRecipe,
  type BoardRecipeInput,
  type StageName,
} from '../../content/boards/recipe-schema';
import type HexMapModel from '../../map/models/hex-map-model';
import type { TokenRegistry } from '../../map/models/token-registry';
import { GameBoards } from '../../world/game-boards';
import { BoardCellMap } from '../board-cell-map';
import { attemptSeed } from '../board-seed';
import type { BoardDescriptor } from '../board-descriptors';
import { hashStaticDrawing } from '../drawing-hash';
import { assertDrawnTokenIds } from '../drawn-token-ids';
import { assembleHexMapModel } from '../hex-map-assembly';
import { measureBoard, type BoardMeasurements } from '../measure-board';
import { VOID_CELL } from '../resolved-cell';
import { prepareBoardRecipe, type PreparedBoardRecipe } from './prepare-board-recipe';
import { BOARD_PIPELINE_V1_STAGES, BOARD_PIPELINE_V2_STAGES } from './registry';
import { BoardTrace } from './trace';
import type { BoardAttempt, BoardGeneration } from './generation-diagnostics';
import type { BoardDraft, BoardRegion, CheckResult, RegionLink } from './types';

export const MAX_ATTEMPTS = 12;
export const BOARD_PIPELINE_VERSION = 3;

export interface RunBoardPipelineInput {
  boardId: string;
  seed: string;
  params?: Record<string, unknown>;
  pipelineVersion?: number;
  game: GameBoards;
}

export interface PipelineBoard {
  map: HexMapModel;
  descriptor: BoardDescriptor;
  generation?: Omit<BoardGeneration, 'hash'>;
  trace: BoardTrace;
  regions: BoardRegion[];
  links: RegionLink[];
  cells: BoardCellMap;
  measures: BoardMeasurements | null;
}

type RejectedCheck = Extract<CheckResult, { ok: false }> & { check: string };
type AttemptResult = { ok: true; draft: BoardDraft } | RejectedCheck;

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

export function pieceStreamLabel(stage: StageName, kind: string, occurrence: number): string {
  const base = `${stage}:${kind}`;
  return occurrence === 1 ? base : `${base}#${occurrence}`;
}

function runStage(
  stage: StageName,
  { recipe, stages }: PreparedBoardRecipe,
  draft: BoardDraft,
  attemptSeedValue: string,
  sourceSeed: string,
  params: Record<string, unknown>,
): { ok: true } | RejectedCheck {
  const seenKinds = new Map<string, number>();
  for (const { kind, streamId, piece, params: parsed } of stages[stage]) {
    const occurrence = (seenKinds.get(kind) ?? 0) + 1;
    if (streamId === undefined) seenKinds.set(kind, occurrence);
    const label =
      streamId === undefined
        ? pieceStreamLabel(stage, kind, occurrence)
        : `${stage}:${kind}@${streamId}`;
    const rng = deriveStream(attemptSeedValue, label);
    const result = piece.run(draft, parsed, {
      recipe,
      seed: streamId === undefined ? attemptSeedValue : rng.state.seed,
      sourceSeed,
      params,
      rng,
    });
    if (stage === 'checks') {
      const checked = result as CheckResult;
      if (!checked.ok) return { ...checked, check: kind };
    }
  }
  return { ok: true };
}

function runAttempt(
  boardId: string,
  prepared: PreparedBoardRecipe,
  attemptSeedValue: string,
  sourceSeed: string,
  params: Record<string, unknown>,
): AttemptResult {
  const { recipe } = prepared;
  const draft: BoardDraft = {
    boardId,
    frame: recipe.frame,
    background: recipe.background,
    entryObject: recipe.entryObject,
    cellMap: new BoardCellMap(),
    regions: [],
    links: [],
    trace: new BoardTrace(),
  };

  for (const stage of STAGE_NAMES) {
    const result = runStage(stage, prepared, draft, attemptSeedValue, sourceSeed, params);
    if (!result.ok) return result;
  }
  return foreignPlacement(recipe, draft) ?? { ok: true, draft };
}

function foreignPlacement(recipe: BoardRecipe, draft: BoardDraft): RejectedCheck | null {
  if (draft.drawing) assertDrawingDimension(recipe, draft.drawing);
  for (const [, cell] of draft.cellMap.entries()) {
    for (const key of [cell.hexobject?.hexobjectKey, cell.hexobject?.cover]) {
      const reason = key && boardPlacementViolation(recipe, key);
      if (reason) return { ok: false, check: 'dimension', code: 'FOREIGN_DIMENSION', reason };
    }
  }
  return null;
}

function describeBoard(
  recipe: BoardRecipe,
  draft: BoardDraft,
  seed: string,
  attempt: number,
  params: Record<string, unknown>,
): BoardDescriptor {
  if (recipe.kind === 'static') {
    return {
      kind: 'STATIC',
      id: recipe.id,
      drawingHash: draft.drawing ? hashStaticDrawing(draft.drawing) : undefined,
    };
  }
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
  draft: BoardDraft,
  seed: string,
  params: Record<string, unknown>,
  pipelineVersion: number,
  attempts: BoardAttempt[],
  tokens: TokenRegistry,
): PipelineBoard {
  const map = assembleHexMapModel({
    boardId: draft.boardId,
    tokens,
    boardColumns: recipe.frame.columns,
    boardRows: recipe.frame.rows,
    background: recipe.background,
    fogPolicy: fogPolicyOf(recipe.fog),
    cellAt: (coord) => draft.cellMap.get(coord) ?? VOID_CELL,
  });

  if (recipe.kind === 'static') assertDrawnTokenIds(map, recipe.id);
  return {
    map,
    descriptor: describeBoard(recipe, draft, seed, attempts.length - 1, params),
    ...(recipe.kind === 'static'
      ? {}
      : {
          generation: {
            recipeId: recipe.id,
            recipeVersion: generatedVersion(recipe),
            pipelineVersion,
            tracedCells: draft.trace.cellCount,
            attempts,
          },
        }),
    trace: draft.trace,
    regions: draft.regions,
    links: draft.links,
    cells: draft.cellMap,
    measures: recipe.entryObject ? measureBoard(draft.cellMap, recipe.entryObject) : null,
  };
}

function runPreparedBoard(
  prepared: PreparedBoardRecipe,
  input: RunBoardPipelineInput,
  pipelineVersion: number,
): PipelineBoard {
  const { recipe } = prepared;
  const boardId = recipe.kind === 'static' ? recipe.id : input.boardId;
  const params = input.params ?? {};
  const regularAttempts = recipe.kind === 'static' ? 1 : MAX_ATTEMPTS;
  const attempts: BoardAttempt[] = [];
  for (let attempt = 0; attempt <= regularAttempts; attempt += 1) {
    const fallback = attempt === regularAttempts;
    const seed = fallback ? recipe.fallbackSeed : attemptSeed(input.seed, attempt);
    if (seed === undefined) break;
    const result = runAttempt(boardId, prepared, seed, input.seed, params);
    if (result.ok) {
      attempts.push({ attempt, fallback, outcome: 'accepted' });
      const { tokens } = input.game;
      return finalize(recipe, result.draft, input.seed, params, pipelineVersion, attempts, tokens);
    }
    const { check, code, reason } = result;
    attempts.push({ attempt, fallback, outcome: 'rejected', check, code, reason });
  }
  throw new BoardPipelineError(recipe.id, attempts);
}

const BOARD_PIPELINES = new Map([
  [1, BOARD_PIPELINE_V1_STAGES],
  [2, BOARD_PIPELINE_V2_STAGES],
  [3, BOARD_PIPELINE_V2_STAGES],
]);

export function prepareBoardPipeline(recipe: BoardRecipeInput, version: number) {
  const stages = BOARD_PIPELINES.get(version);
  if (!stages) throw new Error(`Unsupported board pipeline version ${version}`);
  return prepareBoardRecipe(recipe, stages, version >= 3);
}

export function runBoardPipeline(
  recipe: BoardRecipeInput,
  input: RunBoardPipelineInput,
): PipelineBoard {
  const version = input.pipelineVersion ?? BOARD_PIPELINE_VERSION;
  return runPreparedBoard(prepareBoardPipeline(recipe, version), input, version);
}
