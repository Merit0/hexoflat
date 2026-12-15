import { describe, expect, it } from 'vitest';
import { runBoardPipeline } from '../../../boards/pipeline/run-board-pipeline';
import { DELVE_LEVEL_KINDS, delveLevelBoard } from '../../../delves/delve-levels';
import { HEXOBJECT_KEYS } from '../../../registry/hexobjects-registry';
import { DELVE_PROFILES } from '../../delves';
import { BOARD_MODELS } from './index';
import { testGame } from '../../../world/game-boards-test-setup';
import { tokenOn } from '../../../world/token-commands';

const SEEDS = 200;
const DELVE_PARAMS: Record<string, Record<string, unknown>> = Object.fromEntries(
  DELVE_LEVEL_KINDS.map((kind) => {
    const { recipe, params } = delveLevelBoard(DELVE_PROFILES[0], kind);
    return [recipe.id, params];
  }),
);

describe('generated dungeon boards', () => {
  for (const [id, model] of Object.entries(BOARD_MODELS)) {
    it(`never place a fireplace on ${id} (${SEEDS} seeds)`, () => {
      for (let i = 0; i < SEEDS; i += 1) {
        const built = runBoardPipeline(model, {
          boardId: model.id,
          seed: `${id}-fireplace-${i}`,
          params: DELVE_PARAMS[id],
          game: testGame(),
        });
        const keys = built.map.tiles.map((tile) => tokenOn(built.map, tile)?.hexobjectKey);
        expect(keys).not.toContain(HEXOBJECT_KEYS.FIREPLACE);
      }
    });
  }
});
