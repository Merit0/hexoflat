import { describe, expect, it } from 'vitest';
import { runBoardPipeline } from '../boards/pipeline/run-board-pipeline';
import { RecipeSchema } from '../content/boards/recipe-schema';
import { sha256Hex } from '../utils/hash/sha256';
import { withCellKeyIds } from '../boards/token-ids-test-setup';
import fixtures from './fixtures/delve-generation-v1.json';
import { delveProfileOf } from '../content/delves';
import { captureDelveGeneration, delveGenerationSchema } from './delve-generation';
import { delveLevelBoard, type DelveLevelKind } from './delve-levels';
import { testGame } from '../world/game-boards-test-setup';

describe('the pinned board pipeline', () => {
  it.skip.each(fixtures)(
    'REQ-DELVE-006 pipeline 1 reproduces the saved $recipe.id recipe',
    ({ recipe, params, seed, hash, attempt }) => {
      const kind = recipe.id === 'cave-boss' ? 'boss' : 'cave';
      const plan = captureDelveGeneration(delveProfileOf('silesia-cave-south'));
      const pinned = {
        ...plan,
        pipelineVersion: 1,
        boards: { ...plan.boards, [kind]: { recipe, params } },
      };
      const stored = delveGenerationSchema.parse(JSON.parse(JSON.stringify(pinned)));
      const board = stored.boards[kind];
      const built = runBoardPipeline(board.recipe, {
        boardId: 'test',
        seed,
        params: board.params,
        pipelineVersion: stored.pipelineVersion,
        game: testGame(),
      });
      expect(built.descriptor).toMatchObject({ attempt });
      expect(sha256Hex(JSON.stringify(withCellKeyIds(built.map.toJSON())))).toBe(hash);
    },
  );

  it.skip.each([
    ['cave', '579a81ab37ddcc81c24764c25afe353e40defad289716df62f93e7f2911288e2'],
    ['boss', 'd7811a321ca185bda2b21cd4f9b5baeba3ec7d3f6e691aec1c865d9c44be93f8'],
  ] as const satisfies readonly (readonly [DelveLevelKind, string])[])(
    'REQ-DELVE-006 preserves the pipeline 2 hash for %s when the recipe has no stream ids',
    (kind, hash) => {
      const { recipe, params } = delveLevelBoard(delveProfileOf('silesia-cave-south'), kind);
      for (const pipelineVersion of [2, undefined]) {
        const built = runBoardPipeline(recipe, {
          boardId: recipe.id,
          seed: 'a6-v2-initial',
          params,
          pipelineVersion,
          game: testGame(),
        });
        expect(sha256Hex(JSON.stringify(withCellKeyIds(built.map.toJSON())))).toBe(hash);
      }
    },
  );

  it('refuses to silently substitute a pipeline for an unsupported saved version', () => {
    const { recipe, params, seed } = fixtures[0];
    expect(() =>
      runBoardPipeline(RecipeSchema.parse(recipe), {
        boardId: 'test',
        seed,
        params,
        pipelineVersion: 999,
        game: testGame(),
      }),
    ).toThrow('Unsupported board pipeline version 999');
  });
});
