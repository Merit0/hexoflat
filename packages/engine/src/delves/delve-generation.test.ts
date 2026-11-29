import { describe, expect, it } from 'vitest';
import { runBoardPipeline } from '../boards/pipeline/run-board-pipeline';
import { RecipeSchema } from '../content/boards/recipe-schema';
import { sha256Hex } from '../utils/hash/sha256';
import fixtures from './fixtures/delve-generation-v1.json';

describe('the pinned board pipeline', () => {
  it.each(fixtures)(
    'REQ-DELVE-006 pipeline 1 reproduces the saved $recipe.id recipe',
    ({ recipe, params, seed, hash, attempt }) => {
      const built = runBoardPipeline(RecipeSchema.parse(recipe), {
        seed,
        params,
        pipelineVersion: 1,
      });
      expect(built.descriptor).toMatchObject({ attempt });
      expect(sha256Hex(JSON.stringify(built.map.toJSON()))).toBe(hash);
    },
  );

  it('refuses to silently substitute a pipeline for an unsupported saved version', () => {
    const { recipe, params, seed } = fixtures[0];
    expect(() =>
      runBoardPipeline(RecipeSchema.parse(recipe), { seed, params, pipelineVersion: 999 }),
    ).toThrow('Unsupported board pipeline version 999');
  });
});
