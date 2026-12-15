import { assertDrawingDimension } from '../../boards/board-dimension';
import { StaticBoardDrawingSchema } from './schemas';
import { prepareBoardRecipe } from '../../boards/pipeline/prepare-board-recipe';
import { BOARD_ATLAS, BoardAtlasSchema, assertAtlasExits } from './atlas';
import { STATIC_DRAWINGS, type StaticBoardDrawing } from './index';
import { assertDrawingSchemas } from './drawing-legend';
import { BOARD_CATALOGUE } from './board-catalogue';
import { buildStaticBoard } from '../../boards/build-static-board';
import { assertTransitionContracts } from './validate-transitions';
import { GameBoards } from '../../world/game-boards';

export function validateBoardContent(
  drawings: readonly StaticBoardDrawing[] = STATIC_DRAWINGS,
): void {
  assertDrawingSchemas(drawings);
  const atlas = BoardAtlasSchema.safeParse(BOARD_ATLAS);
  if (!atlas.success) {
    throw new Error(`board atlas failed content schema validation:\n${atlas.error.message}`);
  }
  assertAtlasExits(drawings);
  assertTransitionContracts(undefined, drawings);
  for (const drawing of drawings) buildStaticBoard(drawing, undefined, new GameBoards());
  for (const { recipe } of Object.values(BOARD_CATALOGUE)) {
    const { recipe: parsed } = prepareBoardRecipe(recipe);
    for (const piece of parsed.stages.form) {
      if (piece.kind === 'drawing')
        assertDrawingDimension(parsed, StaticBoardDrawingSchema.parse(piece.drawing));
    }
  }
}
