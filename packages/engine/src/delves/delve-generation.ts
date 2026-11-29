import { z } from 'zod';
import { BOARD_PIPELINE_VERSION } from '../boards/pipeline/run-board-pipeline';
import { RecipeSchema } from '../content/boards/recipe-schema';
import type { DelveProfile } from '../content/delves';
import { entryPuzzleSchema } from '../content/delves/delve-profile-schema';
import { DELVE_LEVEL_KINDS, delveLevelBoard } from './delve-levels';

const generationBoardSchema = z.strictObject({
  recipe: RecipeSchema,
  params: z.record(z.string(), z.json()),
});

export const delveGenerationSchema = z.strictObject({
  pipelineVersion: z.number().int().positive(),
  boards: z.record(z.enum(DELVE_LEVEL_KINDS), generationBoardSchema),
  entryPuzzle: entryPuzzleSchema.optional(),
  entryQuestId: z.string().min(1).optional(),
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
