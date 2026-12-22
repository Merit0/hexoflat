import { describe, expect, it } from 'vitest';
import { contentKey } from '../../content/content-keys';
import type { BoardRecipeInput } from '../../content/boards/recipe-schema';
import { EDimension } from '../../dimensions/dimensions';
import { HEXOBJECT_KEYS } from '../../registry/hexobjects-registry';
import { BOARD_COLUMNS, BOARD_ROWS } from '../board-size';
import { runBoardPipeline } from './run-board-pipeline';
import { testGame } from '../../world/game-boards-test-setup';
import { tokenOn } from '../../world/token-commands';

const SPRING = contentKey('healing-spring');

const SOMETIMES_FOREIGN: BoardRecipeInput = {
  id: 'dimension-retry-probe',
  dimension: EDimension.UNDERWORLD,
  foreignPlacements: ['stone-wall'],
  version: 1,
  kind: 'generated',
  frame: { columns: BOARD_COLUMNS, rows: BOARD_ROWS },
  background: '',
  fog: 'SIGHT',
  entryObject: HEXOBJECT_KEYS.CAVE_EXIT,
  stages: {
    form: [{ kind: 'blobs', count: [4, 5], radius: 2, link: 'branch' }],
    bounds: [{ kind: 'wall', enclose: true, hexobject: 'stone-wall' }],
    gates: [{ kind: 'entry' }],
    objects: [
      {
        kind: 'rules',
        rules: [{ id: 'spring', pick: SPRING, count: 1, where: { region: 'deep' }, chance: '1/2' }],
      },
    ],
    checks: [{ kind: 'shape', minRegions: 4 }, { kind: 'reachable' }],
  },
};

function springsOn(seed: string): number {
  return runBoardPipeline(SOMETIMES_FOREIGN, {
    boardId: SOMETIMES_FOREIGN.id,
    seed,
    game: testGame(),
  }).map.cells.filter(
    (tile) =>
      tokenOn(
        runBoardPipeline(SOMETIMES_FOREIGN, {
          boardId: SOMETIMES_FOREIGN.id,
          seed,
          game: testGame(),
        }).map,
        tile,
      )?.hexobjectKey === SPRING,
  ).length;
}

describe('REQ-GEN-DIM-01: a foreign object in one attempt makes the next attempt run', () => {
  it('a recipe that places a foreign object on attempt 1 is built on a later attempt without a throw', () => {
    const seeds = Array.from({ length: 40 }, (_, index) => `dim-${index}`);
    const built = seeds.map((seed) => ({
      seed,
      board: runBoardPipeline(SOMETIMES_FOREIGN, {
        boardId: SOMETIMES_FOREIGN.id,
        seed,
        game: testGame(),
      }),
    }));
    const retried = built.find(({ board }) => {
      const [first] = board.generation!.attempts;
      return first.outcome === 'rejected' && first.code === 'FOREIGN_DIMENSION';
    });
    expect(retried).toBeDefined();
    const { attempts } = retried!.board.generation!;
    expect(attempts[0]).toMatchObject({
      attempt: 0,
      outcome: 'rejected',
      check: 'dimension',
      code: 'FOREIGN_DIMENSION',
      reason: `recipe:dimension-retry-probe: place ${SPRING} in underworld; object belongs to earth`,
    });
    expect(attempts.at(-1)!.outcome).toBe('accepted');
    expect(springsOn(retried!.seed)).toBe(0);
    expect(retried!.board.descriptor).toMatchObject({ attempt: attempts.length - 1 });
  });

  it('no seed of the probe recipe leaves a foreign object on the built board', () => {
    for (let index = 0; index < 40; index += 1) expect(springsOn(`dim-${index}`)).toBe(0);
  });
});
