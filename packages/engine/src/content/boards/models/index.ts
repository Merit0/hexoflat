import type { BoardRecipeInput } from '../recipe-schema';
import { BOARD_CATALOGUE } from '../board-catalogue';

export const BOARD_MODELS: Record<string, BoardRecipeInput> = Object.fromEntries(
  Object.entries(BOARD_CATALOGUE).flatMap(([id, row]) =>
    row.origin === 'generated' ? [[id, row.recipe]] : [],
  ),
);
