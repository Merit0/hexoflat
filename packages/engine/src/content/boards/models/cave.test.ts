import { describe, expect, it } from 'vitest';
import { RecipeSchema } from '../recipe-schema';
import { runBoardPipeline } from '../../../board-setup/pipeline/run-board-pipeline';
import { CAVE_MODEL } from './cave';

describe('CAVE_MODEL', () => {
  it('is a valid recipe', () => {
    expect(() => RecipeSchema.parse(CAVE_MODEL)).not.toThrow();
  });

  it('has a fallback seed that builds', () => {
    const fallback = runBoardPipeline(
      { ...CAVE_MODEL, fallbackSeed: CAVE_MODEL.fallbackSeed },
      { boardId: 'test', mapId: 'cave', seed: CAVE_MODEL.fallbackSeed },
    );
    expect(fallback.map.cells.length).toBeGreaterThan(0);
  });
});
