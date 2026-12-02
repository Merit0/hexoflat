import type { THexobjectKey } from '../../../registry/hexobjects-registry';
import { BOARD_COLUMNS, BOARD_ROWS } from '../../../boards/board-size';
import type { BoardRecipeInput } from '../recipe-schema';
import type { BoardFog, StaticBoardDrawing } from '../schemas';

export function staticRecipe(
  drawing: StaticBoardDrawing,
  options: { fog?: BoardFog; entryObject?: THexobjectKey } = {},
): BoardRecipeInput {
  return {
    id: drawing.id,
    dimension: drawing.dimension,
    kind: 'static',
    frame: { columns: BOARD_COLUMNS, rows: BOARD_ROWS },
    background: drawing.background,
    fog: options.fog ?? drawing.fog,
    entryObject: options.entryObject,
    stages: {
      form: [{ kind: 'drawing', drawing }],
      relief: [{ kind: 'drawing' }],
      gates: [{ kind: 'drawing' }, { kind: 'exits' }],
      objects: [{ kind: 'drawing' }],
      bounds: [{ kind: 'void' }],
    },
  };
}
