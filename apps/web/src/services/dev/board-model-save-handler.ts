import { prepareBoardRecipe } from '@hexoflat/engine/boards/pipeline/prepare-board-recipe';
import { runBoardPipeline } from '@hexoflat/engine/boards/pipeline/run-board-pipeline';
import { delveRecipeReplacementProblems } from '@hexoflat/engine/content/delves/validate-delve-recipes';
import { BOARD_MODELS } from '@hexoflat/engine/content/boards/models/index';
import { serializeBoardModel } from '@hexoflat/engine/boards/board-model-serializer';
import type { BoardRecipeInput } from '@hexoflat/engine/content/boards/recipe-schema';
import { GameBoards } from '@hexoflat/engine/world/game-boards';

export interface BoardModelSaveHandlerResult {
  status: number;
  body: { ok: boolean; reason?: string };
  fileName?: string;
  fileContent?: string;
}

function reject(status: number, reason: string): BoardModelSaveHandlerResult {
  return { status, body: { ok: false, reason } };
}

export function handleBoardModelSaveRequest(rawBody: string): BoardModelSaveHandlerResult {
  let candidate: unknown;
  try {
    candidate = JSON.parse(rawBody);
  } catch {
    return reject(400, 'request body is not valid JSON');
  }

  try {
    const { recipe } = prepareBoardRecipe(candidate);
    if (recipe.kind !== 'generated') return reject(400, 'only generated models can be saved');
    if (!Object.hasOwn(BOARD_MODELS, recipe.id))
      return reject(400, `unknown model id "${recipe.id}"`);
    const problems = delveRecipeReplacementProblems(recipe);
    if (problems.length) return reject(400, problems.join('\n'));
    runBoardPipeline(recipe, {
      boardId: recipe.id,
      seed: recipe.fallbackSeed ?? 'board-model-validation',
      game: new GameBoards(),
    });
    return {
      status: 200,
      body: { ok: true },
      fileName: `${recipe.id}.ts`,
      fileContent: serializeBoardModel(candidate as BoardRecipeInput),
    };
  } catch (error) {
    return reject(400, error instanceof Error ? error.message : String(error));
  }
}
