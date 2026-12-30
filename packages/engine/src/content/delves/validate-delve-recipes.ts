import { isTerrainPassable } from '../../boards/terrain';
import {
  runBoardPipeline,
  type PipelineBoard,
} from '../../board-setup/pipeline/run-board-pipeline';
import { DELVE_LEVEL_KINDS, delveLevelBoard, delveLevelRecipeId } from '../../delves/delve-levels';
import { BOARD_MODELS } from '../boards/models';
import { coordinateKey } from '../../utils/hex-utils';
import type { DelveProfile } from '.';

function boundaryBoardProblem({ map, border, doorway }: PipelineBoard): string | null {
  if (!doorway) return 'a boundary needs a doorway';
  const walls = map.cells.filter(({ cellType }) => !isTerrainPassable(cellType));
  const onBorder = new Set(border.map(coordinateKey));
  const matches = walls.every(({ coordinates }) => onBorder.has(coordinateKey(coordinates)));
  if (border.length > 0 && matches && walls.length === border.length) return null;
  return 'a boundary needs an impassable border and no other impassable cell';
}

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
      const built = runBoardPipeline(recipe, { boardId: id, mapId: id, seed, params });
      const problem = params.boundary && boundaryBoardProblem(built);
      return problem ? [`recipe "${id}" for ${kind}: ${problem}`] : [];
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      return [`recipe "${id}" for ${kind}: ${reason}`];
    }
  });
}
