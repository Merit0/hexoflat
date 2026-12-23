import { runBoardPipeline } from '../../board-setup/pipeline/run-board-pipeline';
import { DELVE_LEVEL_KINDS, delveLevelBoard, delveLevelRecipeId } from '../../delves/delve-levels';
import { BOARD_MODELS } from '../boards/models';
import type { DelveProfile } from '.';

export function delveRecipeProblems(profile: DelveProfile): string[] {
  return DELVE_LEVEL_KINDS.flatMap((kind) => {
    const id = delveLevelRecipeId(profile, kind);
    if (!Object.hasOwn(BOARD_MODELS, id)) return [`unknown recipe "${id}"`];
    const { recipe, params } = delveLevelBoard(profile, kind);
    if (recipe.dimension !== profile.dimension)
      return [`recipe "${id}" belongs to ${recipe.dimension}, not to ${profile.dimension}`];
    if (recipe.kind !== 'generated') return [`recipe "${id}" for ${kind} must be generated`];
    try {
      const seed = recipe.fallbackSeed ?? 'delve-recipe-validation';
      runBoardPipeline(recipe, { boardId: id, mapId: id, seed, params });
      return [];
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      return [`recipe "${id}" for ${kind}: ${reason}`];
    }
  });
}
