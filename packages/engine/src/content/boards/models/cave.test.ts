import { describe, expect, it } from 'vitest';
import { RecipeSchema } from '../recipe-schema';
import { runBoardPipeline } from '../../../boards/pipeline/run-board-pipeline';
import { HEXOBJECT_KEYS } from '../../../registry/hexobjects-registry';
import { CAVE_MODEL } from './cave';
import { testGame } from '../../../world/game-boards-test-setup';
import { tokenOn } from '../../../world/token-commands';

const SEEDS = 500;

describe('CAVE_MODEL', () => {
  it('is a valid recipe', () => {
    expect(() => RecipeSchema.parse(CAVE_MODEL)).not.toThrow();
  });

  it.skip(`builds on ${SEEDS} seeds with every rule done or explained and the two squads without a boss (REQ-BOARD-004, REQ-BOARD-006)`, () => {
    for (let i = 0; i < SEEDS; i += 1) {
      const built = runBoardPipeline(CAVE_MODEL, {
        boardId: CAVE_MODEL.id,
        seed: `cave-model-${i}`,
        game: testGame(),
      });
      const keys = built.map.tiles.map((tile) => tokenOn(built.map, tile)?.hexobjectKey);

      expect(keys).toContain(HEXOBJECT_KEYS.CAVE_EXIT);
      expect(keys).not.toContain(HEXOBJECT_KEYS.SKELETOR);
      const encounters = built.map.tiles.flatMap((tile) => {
        const hexobject = tokenOn(built.map, tile);
        return hexobject && 'creature' in hexobject && hexobject.creature.squad
          ? [hexobject.hexobjectKey]
          : [];
      });
      expect(encounters.sort()).toEqual(['lone-skeleton', 'skeleton-pack']);
      for (const outcome of built.trace.ruleOutcomes) {
        if (outcome.outcome === 'short') {
          expect(built.trace.shortfalls.some((item) => item.ruleId === outcome.ruleId)).toBe(true);
        }
      }
    }
  });

  it.skip('stays close to the V0 measurements of the old cave', () => {
    for (let i = 0; i < 100; i += 1) {
      const measures = runBoardPipeline(CAVE_MODEL, {
        boardId: CAVE_MODEL.id,
        seed: `cave-measure-${i}`,
        game: testGame(),
      }).measures;
      expect(measures?.passableTiles).toBeGreaterThanOrEqual(60);
      expect(measures?.passableTiles).toBeLessThanOrEqual(115);
      expect(measures?.farthestPassableSteps).toBeLessThanOrEqual(32);
    }
  });

  it('has a fallback seed that builds', () => {
    const fallback = runBoardPipeline(
      { ...CAVE_MODEL, fallbackSeed: CAVE_MODEL.fallbackSeed },
      { boardId: 'test', seed: CAVE_MODEL.fallbackSeed, game: testGame() },
    );
    expect(fallback.map.tiles.length).toBeGreaterThan(0);
  });
});
