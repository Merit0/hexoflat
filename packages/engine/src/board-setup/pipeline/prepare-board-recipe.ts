import { CELL_PIECES } from '../../board-creator/cell-pieces';
import type { CellStep } from '../../board-creator/create-board-plan';
import {
  RecipeSchema,
  STAGE_NAMES,
  type BoardRecipe,
  type PieceParams,
  type StageName,
} from '../../content/boards/recipe-schema';

export interface PreparedBoardRecipe {
  recipe: BoardRecipe;
  steps: readonly CellStep[];
}

function pieceSteps(recipe: BoardRecipe, stage: StageName, namedStreams: boolean) {
  const usedStreams = new Set<string>();
  const seenKinds = new Map<string, number>();
  return recipe.stages[stage].map((raw: PieceParams, index) => {
    const { streamId: named, ...params } = raw;
    const { kind } = params;
    const streamId = namedStreams ? named : undefined;
    const occurrence = (seenKinds.get(kind) ?? 0) + 1;
    if (streamId === undefined) seenKinds.set(kind, occurrence);
    else {
      const label = `${kind}@${streamId}`;
      if (usedStreams.has(label))
        throw new Error(
          `recipe "${recipe.id}": duplicate streamId "${streamId}" in ${stage}:${kind}`,
        );
      usedStreams.add(label);
    }
    return { index, params, step: { stage, kind, occurrence, streamId } };
  });
}

export function prepareBoardRecipe(input: unknown, namedStreams = true): PreparedBoardRecipe {
  const recipe = RecipeSchema.parse(input);
  const steps = STAGE_NAMES.flatMap((stage) =>
    pieceSteps(recipe, stage, namedStreams).map(({ index, params, step }): CellStep => {
      const { kind } = step;
      const pieces = CELL_PIECES[stage];
      if (!Object.hasOwn(pieces, kind))
        throw new Error(`recipe "${recipe.id}": no ${stage} piece "${kind}" at index ${index}`);
      const piece = pieces[kind];
      const parsed = piece.schema.safeParse(params);
      if (!parsed.success)
        throw new Error(
          `recipe "${recipe.id}": ${stage} piece "${kind}" at index ${index}: ${parsed.error.message}`,
        );
      return { ...step, piece, params: parsed.data };
    }),
  );
  return { recipe, steps };
}
