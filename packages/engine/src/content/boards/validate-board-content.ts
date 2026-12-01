import { assertDrawingDimension } from '../../boards/board-dimension';
import { StaticBoardDrawingSchema } from './schemas';
import { prepareBoardRecipe } from '../../boards/pipeline/prepare-board-recipe';
import { BOARD_ATLAS, BoardAtlasSchema, assertAtlasExits } from './atlas';
import { STATIC_DRAWINGS, type StaticBoardDrawing } from './index';
import { BOARD_CATALOGUE } from './board-catalogue';

export function validateBoardContent(
  drawings: readonly StaticBoardDrawing[] = STATIC_DRAWINGS,
): void {
  for (const drawing of drawings) {
    const result = StaticBoardDrawingSchema.safeParse(drawing);
    if (!result.success) {
      throw new Error(
        `static drawing "${drawing.id}" failed content schema validation:\n${result.error.message}`,
      );
    }
  }
  const atlas = BoardAtlasSchema.safeParse(BOARD_ATLAS);
  if (!atlas.success) {
    throw new Error(`board atlas failed content schema validation:\n${atlas.error.message}`);
  }
  assertAtlasExits(drawings);
  for (const { recipe } of Object.values(BOARD_CATALOGUE)) {
    const { recipe: parsed } = prepareBoardRecipe(recipe);
    for (const piece of parsed.stages.form) {
      if (piece.kind === 'drawing')
        assertDrawingDimension(parsed, StaticBoardDrawingSchema.parse(piece.drawing));
    }
  }
}
