import { z } from 'zod';
import { BOARD_PIPELINE_VERSION } from '../boards/pipeline/run-board-pipeline';
import { RecipeSchema } from '../content/boards/recipe-schema';
import type { DelveProfile } from '../content/delves';
import { pickRandom } from '../utils/random';
import { deriveStream } from '../utils/random-seeded';
import { DELVE_LEVEL_KINDS, delveLevelBoard } from './delve-levels';

const generationBoardSchema = z.strictObject({
  recipe: RecipeSchema,
  params: z.record(z.string(), z.json()),
});

export const delveGenerationSchema = z.strictObject({
  pipelineVersion: z.number().int().positive(),
  boards: z.record(z.enum(DELVE_LEVEL_KINDS), generationBoardSchema),
  entryQuestId: z.string().min(1).optional(),
});

export function selectDelveEntryQuest(
  { entryQuests }: Pick<DelveProfile, 'entryQuests'>,
  seed: string,
): string | undefined {
  return pickRandom(entryQuests, deriveStream(seed, 'entry-quest')) ?? undefined;
}

export function captureDelveGeneration(profile: DelveProfile, seed: string) {
  const boards = Object.fromEntries(
    DELVE_LEVEL_KINDS.map((kind) => [kind, delveLevelBoard(profile, kind)]),
  );
  return delveGenerationSchema.parse(
    structuredClone({
      pipelineVersion: BOARD_PIPELINE_VERSION,
      boards,
      entryQuestId: selectDelveEntryQuest(profile, seed),
    }),
  );
}
