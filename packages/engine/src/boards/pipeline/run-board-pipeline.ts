import { assertBoardPlacement, assertDrawingDimension } from '../board-dimension';
import { deriveStream } from '../../utils/random-seeded';
import {
  STAGE_NAMES,
  type BoardRecipe,
  type BoardRecipeInput,
  type StageName,
} from '../../content/boards/recipe-schema';
import type HexMapModel from '../../map/models/hex-map-model';
import { BoardCellMap } from '../board-cell-map';
import { attemptSeed } from '../board-seed';
import type { BoardDescriptor } from '../board-descriptors';
import { hashStaticDrawing } from '../drawing-hash';
import { assembleHexMapModel } from '../hex-map-assembly';
import { measureBoard, type BoardMeasurements } from '../measure-board';
import { VOID_CELL } from '../resolved-cell';
import { prepareBoardRecipe, type PreparedBoardRecipe } from './prepare-board-recipe';
import { BOARD_PIPELINE_V1_STAGES, BOARD_PIPELINE_V2_STAGES } from './registry';
import { BoardTrace } from './trace';
import type { BoardDraft, BoardRegion, CheckResult, RegionLink } from './types';

export const MAX_ATTEMPTS = 12;
export const BOARD_PIPELINE_VERSION = 2;

export interface RunBoardPipelineInput {
  seed: string;
  params?: Record<string, unknown>;
  pipelineVersion?: number;
}

export interface PipelineBoard {
  map: HexMapModel;
  descriptor: BoardDescriptor;
  trace: BoardTrace;
  regions: BoardRegion[];
  links: RegionLink[];
  measures: BoardMeasurements | null;
}

type AttemptResult = { ok: true; draft: BoardDraft } | { ok: false; reason: string };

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
): CheckResult {
  const seenKinds = new Map<string, number>();
  for (const { kind, piece, params: parsed } of stages[stage]) {
    const occurrence = (seenKinds.get(kind) ?? 0) + 1;
    seenKinds.set(kind, occurrence);
    const rng = deriveStream(attemptSeedValue, pieceStreamLabel(stage, kind, occurrence));
    const result = piece.run(draft, parsed, {
      recipe,
      seed: attemptSeedValue,
      sourceSeed,
      params,
      rng,
    });
    if (stage === 'checks' && !(result as CheckResult).ok) return result as CheckResult;
  }
  return { ok: true };
}

function runAttempt(
  prepared: PreparedBoardRecipe,
  attemptSeedValue: string,
  sourceSeed: string,
  params: Record<string, unknown>,
): AttemptResult {
  const { recipe } = prepared;
  const draft: BoardDraft = {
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
  return { ok: true, draft };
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
  return { kind: 'RECIPE', recipeId: recipe.id, version: recipe.version, seed, params, attempt };
}

function finalize(
  recipe: BoardRecipe,
  draft: BoardDraft,
  seed: string,
  attempt: number,
  params: Record<string, unknown>,
): PipelineBoard {
  const map = assembleHexMapModel({
    boardColumns: recipe.frame.columns,
    boardRows: recipe.frame.rows,
    background: recipe.background,
    fogPolicy: recipe.fog,
    cellAt: (coord) => draft.cellMap.get(coord) ?? VOID_CELL,
  });

  if (draft.drawing) assertDrawingDimension(recipe, draft.drawing);
  for (const tile of map.tiles) {
    if (tile.hexobject) assertBoardPlacement(recipe, tile.hexobject.hexobjectKey);
    if (tile.hiddenObject) assertBoardPlacement(recipe, tile.hiddenObject.hexobjectKey);
  }
  return {
    map,
    descriptor: describeBoard(recipe, draft, seed, attempt, params),
    trace: draft.trace,
    regions: draft.regions,
    links: draft.links,
    measures: recipe.entryObject ? measureBoard(map, recipe.entryObject) : null,
  };
}

function runWithStages(
  recipeInput: BoardRecipeInput,
  input: RunBoardPipelineInput,
  stages: typeof BOARD_PIPELINE_V1_STAGES,
): PipelineBoard {
  const prepared = prepareBoardRecipe(recipeInput, stages);
  const { recipe } = prepared;
  const params = input.params ?? {};
  const attempts = recipe.kind === 'static' ? 1 : MAX_ATTEMPTS;
  let lastReason = '';

  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const result = runAttempt(prepared, attemptSeed(input.seed, attempt), input.seed, params);
    if (result.ok) return finalize(recipe, result.draft, input.seed, attempt, params);
    lastReason = result.reason;
  }

  if (recipe.fallbackSeed !== undefined) {
    const result = runAttempt(prepared, recipe.fallbackSeed, input.seed, params);
    if (result.ok) return finalize(recipe, result.draft, input.seed, attempts, params);
    lastReason = result.reason;
  }

  throw new Error(`recipe "${recipe.id}": every attempt failed (${lastReason})`);
}

const BOARD_PIPELINES = new Map([
  [1, BOARD_PIPELINE_V1_STAGES],
  [2, BOARD_PIPELINE_V2_STAGES],
]);

export function runBoardPipeline(
  recipe: BoardRecipeInput,
  input: RunBoardPipelineInput,
): PipelineBoard {
  const version = input.pipelineVersion ?? BOARD_PIPELINE_VERSION;
  const stages = BOARD_PIPELINES.get(version);
  if (!stages) throw new Error(`Unsupported board pipeline version ${version}`);
  return runWithStages(recipe, input, stages);
}
