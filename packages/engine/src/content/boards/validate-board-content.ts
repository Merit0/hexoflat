import { assertDrawingDimension } from '../../boards/board-dimension';
import { StaticBoardDrawingSchema } from './schemas';
import { prepareBoardRecipe } from '../../boards/pipeline/prepare-board-recipe';
import { BOARD_ATLAS, BoardAtlasSchema } from './atlas';
import { STATIC_DRAWINGS } from './index';
import { BOARD_MODELS } from './models';
import {
  CAMPING_RECIPE,
  SILESIA_EAST_RECIPE,
  SILESIA_NORTH_RECIPE,
  SILESIA_RECIPE,
  SILESIA_SOUTH_RECIPE,
  SILESIA_WEST_RECIPE,
} from './recipes';

const RECIPES = [
  CAMPING_RECIPE,
  SILESIA_RECIPE,
  SILESIA_NORTH_RECIPE,
  SILESIA_WEST_RECIPE,
  SILESIA_EAST_RECIPE,
  SILESIA_SOUTH_RECIPE,
  ...Object.values(BOARD_MODELS),
];

export function validateBoardContent(): void {
  for (const drawing of STATIC_DRAWINGS) {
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
  for (const recipe of RECIPES) {
    const { recipe: parsed } = prepareBoardRecipe(recipe);
    for (const piece of parsed.stages.form) {
      if (piece.kind === 'drawing')
        assertDrawingDimension(parsed, StaticBoardDrawingSchema.parse(piece.drawing));
    }
  }
}
