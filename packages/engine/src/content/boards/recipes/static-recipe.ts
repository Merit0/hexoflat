import { BOARD_COLUMNS, BOARD_ROWS } from '../../../boards/board-size';
import type { BoardRecipeInput } from '../recipe-schema';
import type { BoardFog, StaticBoardDrawing } from '../schemas';

export function staticRecipe(
  drawing: StaticBoardDrawing,
  options: { fog?: BoardFog } = {},
): BoardRecipeInput {
  return {
    id: drawing.id,
    dimension: drawing.dimension,
    kind: 'static',
    frame: { columns: BOARD_COLUMNS, rows: BOARD_ROWS },
    background: drawing.background,
    fog: options.fog ?? drawing.fog,
    stages: {
      form: [{ kind: 'drawing', drawing }],
      relief: [{ kind: 'drawing' }],
      gates: [{ kind: 'exits' }],
      bounds: [{ kind: 'void' }],
    },
  };
}
