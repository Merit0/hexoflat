import {
  RecipeSchema,
  STAGE_NAMES,
  type BoardRecipe,
  type StageName,
} from '../../content/boards/recipe-schema';
import { STAGE_REGISTRIES } from './registry';
import type { Piece } from './types';

interface PreparedPiece {
  kind: string;
  piece: Piece<unknown, unknown>;
  params: unknown;
}

export interface PreparedBoardRecipe {
  recipe: BoardRecipe;
  stages: Record<StageName, PreparedPiece[]>;
}

export function prepareBoardRecipe(
  input: unknown,
  registries = STAGE_REGISTRIES,
): PreparedBoardRecipe {
  const recipe = RecipeSchema.parse(input);
  const stages = Object.fromEntries(
    STAGE_NAMES.map((stage) => {
      const registry = registries[stage];
      const pieces = recipe.stages[stage].map((raw, index) => {
        const { kind } = raw;
        if (!Object.hasOwn(registry, kind))
          throw new Error(`recipe "${recipe.id}": no ${stage} piece "${kind}" at index ${index}`);
        const piece = registry[kind];
        const parsed = piece.schema.safeParse(raw);
        if (!parsed.success)
          throw new Error(
            `recipe "${recipe.id}": ${stage} piece "${kind}" at index ${index}: ${parsed.error.message}`,
          );
        return { kind, piece, params: parsed.data };
      });
      return [stage, pieces];
    }),
  ) as PreparedBoardRecipe['stages'];
  return { recipe, stages };
}
