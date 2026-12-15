import { z } from 'zod';
import {
  BOARD_PIPELINE_VERSION,
  prepareBoardPipeline,
} from '../boards/pipeline/run-board-pipeline';
import { delveRosterSchema } from '../content/boards/squad-placement-schema';
import { RecipeSchema } from '../content/boards/recipe-schema';
import type { DelveProfile } from '../content/delves';
import { entryPuzzleSchema } from '../content/delves/delve-profile-schema';
import { DELVE_LEVEL_KINDS, delveLevelBoard } from './delve-levels';

const generationBoardSchema = z.strictObject({
  recipe: RecipeSchema,
  params: z.record(z.string(), z.json()),
});

export const delveGenerationSchema = z
  .strictObject({
    pipelineVersion: z.number().int().positive(),
    boards: z.record(z.enum(DELVE_LEVEL_KINDS), generationBoardSchema),
    entryPuzzle: entryPuzzleSchema,
  })
  .superRefine(({ boards, pipelineVersion }, ctx) => {
    for (const kind of DELVE_LEVEL_KINDS) {
      const { recipe, params } = boards[kind];
      try {
        prepareBoardPipeline(recipe, pipelineVersion);
      } catch (error) {
        ctx.addIssue({ code: 'custom', path: ['boards', kind, 'recipe'], message: String(error) });
      }
      const treasure = recipe.stages.objects.some((piece) => piece.kind === 'delve-treasure');
      if (
        (treasure || params.delveRoster !== undefined) &&
        !delveRosterSchema.safeParse(params.delveRoster).success
      )
        ctx.addIssue({
          code: 'custom',
          path: ['boards', kind, 'params', 'delveRoster'],
          message: 'Invalid pinned delve roster',
        });
    }
  });

export function captureDelveGeneration(profile: DelveProfile) {
  const boards = Object.fromEntries(
    DELVE_LEVEL_KINDS.map((kind) => [kind, delveLevelBoard(profile, kind)]),
  );
  return delveGenerationSchema.parse(
    structuredClone({
      pipelineVersion: BOARD_PIPELINE_VERSION,
      boards,
      entryPuzzle: profile.entryPuzzle,
    }),
  );
}
