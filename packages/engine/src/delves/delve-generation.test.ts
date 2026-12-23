import { describe, expect, it } from 'vitest';
import { runBoardPipeline } from '../board-setup/pipeline/run-board-pipeline';
import { delveProfileOf } from '../content/delves';
import { captureDelveGeneration, delveGenerationSchema } from './delve-generation';
import { DELVE_LEVEL_KINDS } from './delve-levels';

const plan = captureDelveGeneration(delveProfileOf('silesia-cave-south'));

describe('the pinned board pipeline', () => {
  it.each(DELVE_LEVEL_KINDS)(
    'REQ-DELVE-006 a saved pipeline 1 plan of the %s level builds the same board again',
    (kind) => {
      const saved = JSON.stringify({ ...plan, pipelineVersion: 1 });
      const stored = delveGenerationSchema.parse(JSON.parse(saved));
      const { recipe, params } = stored.boards[kind];
      const { pipelineVersion } = stored;
      const build = () =>
        runBoardPipeline(recipe, {
          boardId: 'test',
          mapId: 'cave',
          seed: 'pinned',
          params,
          pipelineVersion,
        });

      const built = build();

      expect(built.generation).toMatchObject({ pipelineVersion: 1 });
      expect(build().map.toJSON()).toEqual(built.map.toJSON());
    },
  );

  it('refuses to silently substitute a pipeline for an unsupported saved version', () => {
    const { recipe, params } = plan.boards.cave;
    expect(() =>
      runBoardPipeline(recipe, {
        boardId: 'test',
        mapId: 'cave',
        seed: 'pinned',
        params,
        pipelineVersion: 999,
      }),
    ).toThrow('Unsupported board pipeline version 999');
  });

  it('REQ-DELVE-006 a saved plan names no token of its boards', () => {
    const cells = Object.values(plan.boards).map(({ recipe }) => Object.keys(recipe.stages));
    for (const stages of cells)
      expect(stages).toEqual(['form', 'relief', 'bounds', 'gates', 'checks']);
    const old = structuredClone(plan) as { boards: { cave: { recipe: object } } };
    Object.assign(old.boards.cave.recipe, { entryObject: 'cave-exit' });
    expect(delveGenerationSchema.safeParse(old).success).toBe(false);
  });
});
