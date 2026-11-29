import { describe, expect, it } from 'vitest';
import { runBoardPipeline } from '../boards/pipeline/run-board-pipeline';
import { RecipeSchema } from '../content/boards/recipe-schema';
import { sha256Hex } from '../utils/hash/sha256';
import fixtures from './fixtures/delve-generation-v1.json';
import { delveProfileOf } from '../content/delves';
import { delveLevelBoard, type DelveLevelKind } from './delve-levels';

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

  it.each([
    ['entry', 'b598aa9cff1c9d9d9a3361951a850ec3ec93f0dcc0b53cf14e99f60c89d9209b'],
    ['cave', '2ff13f6cc19c8d0851a094df0d7ecdfdb33ccc12627e39b3c0e391e03a9a8fd8'],
    ['boss', 'd7811a321ca185bda2b21cd4f9b5baeba3ec7d3f6e691aec1c865d9c44be93f8'],
  ] as const satisfies readonly (readonly [DelveLevelKind, string])[])(
    'REQ-DELVE-006 preserves the pipeline 2 hash for %s when the recipe has no stream ids',
    (kind, hash) => {
      const { recipe, params } = delveLevelBoard(delveProfileOf('silesia-cave-south'), kind);
      const savedRecipe = kind === 'entry' ? RecipeSchema.parse(fixtures[0].recipe) : recipe;
      for (const pipelineVersion of [2, undefined]) {
        const built = runBoardPipeline(savedRecipe, {
          seed: 'a6-v2-initial',
          params,
          pipelineVersion,
        });
        expect(sha256Hex(JSON.stringify(built.map.toJSON()))).toBe(hash);
      }
    },
  );

  it('refuses to silently substitute a pipeline for an unsupported saved version', () => {
    const { recipe, params, seed } = fixtures[0];
    expect(() =>
      runBoardPipeline(RecipeSchema.parse(recipe), { seed, params, pipelineVersion: 999 }),
    ).toThrow('Unsupported board pipeline version 999');
  });
});
