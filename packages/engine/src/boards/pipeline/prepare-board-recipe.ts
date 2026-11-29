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
  streamId?: string;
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
  namedStreams = true,
): PreparedBoardRecipe {
  const recipe = RecipeSchema.parse(input);
  const stages = Object.fromEntries(
    STAGE_NAMES.map((stage) => {
      const registry = registries[stage];
      const usedStreams = new Set<string>();
      const pieces = recipe.stages[stage].map((raw, index) => {
        const { streamId, ...params } = raw;
        const { kind } = params;
        if (!Object.hasOwn(registry, kind))
          throw new Error(`recipe "${recipe.id}": no ${stage} piece "${kind}" at index ${index}`);
        if (namedStreams && streamId !== undefined) {
          const label = `${kind}@${streamId}`;
          if (usedStreams.has(label))
            throw new Error(
              `recipe "${recipe.id}": duplicate streamId "${streamId}" in ${stage}:${kind}`,
            );
          usedStreams.add(label);
        }
        const piece = registry[kind];
        const parsed = piece.schema.safeParse(params);
        if (!parsed.success)
          throw new Error(
            `recipe "${recipe.id}": ${stage} piece "${kind}" at index ${index}: ${parsed.error.message}`,
          );
        return { kind, streamId: namedStreams ? streamId : undefined, piece, params: parsed.data };
      });
      return [stage, pieces];
    }),
  ) as PreparedBoardRecipe['stages'];
  return { recipe, stages };
}
