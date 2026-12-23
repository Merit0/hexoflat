import type { StaticBoardDrawing } from '../content/boards/schemas';
import { staticRecipe } from '../content/boards/recipes/static-recipe';
import { runBoardPipeline, type PipelineBoard } from './pipeline/run-board-pipeline';

export function drawnBoard(drawing: StaticBoardDrawing): PipelineBoard {
  const { id } = drawing;
  return runBoardPipeline(staticRecipe(drawing), { boardId: id, mapId: id, seed: '' });
}
