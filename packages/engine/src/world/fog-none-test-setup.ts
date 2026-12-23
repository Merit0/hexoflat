import { DELVE_ENTRY_MODEL } from '../content/boards/models/delve-entry';
import type { BoardRecipeInput } from '../content/boards/recipe-schema';
import type { StaticBoardDrawing } from '../content/boards/schemas';
import { SILESIA_SOUTH_BOARD } from '../content/boards/static/silesia-south';

export const FOG_NONE_RECIPE = {
  ...DELVE_ENTRY_MODEL,
  fog: 'NONE',
} satisfies BoardRecipeInput;

export const FOG_NONE_DRAWING: StaticBoardDrawing = { ...SILESIA_SOUTH_BOARD, fog: 'NONE' };
