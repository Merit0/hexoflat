import { describe, expect, it } from 'vitest';
import { neckWidths, regionFloorSizes } from '../../../board-setup/pipeline/neck-width-test-setup';
import {
  runBoardPipeline,
  type PipelineBoard,
} from '../../../board-setup/pipeline/run-board-pipeline';
import {
  DELVE_LEVEL_KINDS,
  delveLevelBoard,
  type DelveLevelKind,
} from '../../../delves/delve-levels';
import { BOARD_COLUMNS, BOARD_ROWS } from '../../../boards/board-size';
import { coordinateKey } from '../../../utils/hex-utils';
import { DELVE_PROFILES } from '../../delves';
import { RecipeSchema } from '../recipe-schema';

const SEEDS = 500;
const LEVEL_KINDS = DELVE_LEVEL_KINDS.map((kind) => [kind] as const);

function eachBoard(kind: DelveLevelKind, check: (built: PipelineBoard, seed: string) => void) {
  for (let n = 0; n < SEEDS; n += 1) {
    const { recipe, params } = delveLevelBoard(DELVE_PROFILES[n % DELVE_PROFILES.length], kind);
    const seed = `${kind}-level-${n}`;
    check(runBoardPipeline(recipe, { boardId: recipe.id, mapId: 'cave', seed, params }), seed);
  }
}

describe.each(LEVEL_KINDS)('the %s level board', (kind) => {
  it(`REQ-BOARD-001 is a valid recipe that fits the frame, with a fallback seed that builds`, () => {
    const { recipe, params } = delveLevelBoard(DELVE_PROFILES[0], kind);
    expect(() => RecipeSchema.parse(recipe)).not.toThrow();
    const built = runBoardPipeline(recipe, {
      boardId: recipe.id,
      mapId: 'cave',
      seed: recipe.fallbackSeed!,
      params,
    });
    expect(built.map.cells.length).toBeGreaterThan(0);
  });

  it(`REQ-BOARD-002 REQ-BOARD-005 ${SEEDS} seeds: one floor, void corners, rooms of 19+ hexes, necks of 1-2`, () => {
    eachBoard(kind, (built, seed) => {
      for (const size of regionFloorSizes(built)) expect(size, seed).toBeGreaterThanOrEqual(19);
      for (const { width } of neckWidths(built)) {
        expect(width, seed).toBeGreaterThanOrEqual(1);
        expect(width, seed).toBeLessThanOrEqual(2);
      }
      const keys = new Set(built.map.cells.map(({ coordinates }) => coordinateKey(coordinates)));
      for (const columnIndex of [0, BOARD_COLUMNS - 1])
        for (const rowIndex of [0, BOARD_ROWS - 1])
          expect(keys.has(coordinateKey({ columnIndex, rowIndex })), seed).toBe(false);
    });
  });

  it('REQ-BOARD-007 the same recipe, seed and parameters give the same board', () => {
    const { recipe, params } = delveLevelBoard(DELVE_PROFILES[1], kind);
    for (let n = 0; n < 50; n += 1) {
      const [first, second] = [0, 1].map(() =>
        runBoardPipeline(recipe, {
          boardId: recipe.id,
          mapId: 'cave',
          seed: `same-${n}`,
          params,
        }),
      );
      expect(second.map.toJSON()).toEqual(first.map.toJSON());
    }
  });
});
