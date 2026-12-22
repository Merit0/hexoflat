import { describe, expect, it } from 'vitest';
import { runBoardPipeline } from '../boards/pipeline/run-board-pipeline';
import { RecipeSchema } from '../content/boards/recipe-schema';
import fixtures from './fixtures/delve-generation-v1.json';
import { delveProfileOf } from '../content/delves';
import { captureDelveGeneration, delveGenerationSchema } from './delve-generation';
import { testGame } from '../world/game-boards-test-setup';

describe('the pinned board pipeline', () => {
  it.each(fixtures)(
    'REQ-DELVE-006 a saved pipeline 1 plan of $recipe.id builds the same board again',
    ({ recipe, params, seed, attempt }) => {
      const kind = recipe.id === 'cave-boss' ? 'boss' : 'cave';
      const plan = captureDelveGeneration(delveProfileOf('silesia-cave-south'));
      const pinned = {
        ...plan,
        pipelineVersion: 1,
        boards: { ...plan.boards, [kind]: { recipe, params } },
      };
      const stored = delveGenerationSchema.parse(JSON.parse(JSON.stringify(pinned)));
      const board = stored.boards[kind];
      const build = () =>
        runBoardPipeline(board.recipe, {
          boardId: 'test',
          seed,
          params: board.params,
          pipelineVersion: stored.pipelineVersion,
          game: testGame(),
        });
      const built = build();
      expect(built.descriptor).toMatchObject({ attempt });
      expect(build().map.toJSON()).toEqual(built.map.toJSON());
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
