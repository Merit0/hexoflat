import { fogPolicyOf } from '../board-fog-policy';
import { EDimension } from '../../dimensions/dimensions';
import { describe, expect, it, vi } from 'vitest';
import { buildStaticBoard } from '../build-static-board';
import { SILESIA_BOARD } from '../../content/boards/static/silesia';
import { CAMPING_BOARD } from '../../content/boards/static/camping';
import { HEXOBJECT_KEYS } from '../../registry/hexobjects-registry';
import type { BoardRecipeInput } from '../../content/boards/recipe-schema';
import type { StaticBoardDrawing } from '../../content/boards/schemas';
import { staticRecipe } from '../../content/boards/recipes/static-recipe';
import { hashStaticDrawing } from '../drawing-hash';
import { checkReachable } from './pieces/checks';
import { objectsRules } from './pieces/rules';
import { MAX_ATTEMPTS, pieceStreamLabel, runBoardPipeline } from './run-board-pipeline';
import { testGame } from '../../world/game-boards-test-setup';
import { tokenOn } from '../../world/token-commands';

function recipeFor(
  drawing: StaticBoardDrawing,
  extra: Partial<BoardRecipeInput> = {},
): BoardRecipeInput {
  return {
    ...staticRecipe(drawing, { fog: 'SIGHT', entryObject: HEXOBJECT_KEYS.CAMPING_ENTRANCE }),
    ...extra,
  };
}

describe('runBoardPipeline', () => {
  it.each([
    ['silesia', SILESIA_BOARD, 'SIGHT' as const],
    ['camping', CAMPING_BOARD, 'NONE' as const],
  ])(
    'FORM:drawing + GATES:drawing + OBJECTS:drawing rebuild %s exactly like buildStaticBoard',
    (_name, drawing, fog) => {
      const legacy = buildStaticBoard(drawing, fogPolicyOf(fog), testGame());
      const built = runBoardPipeline(recipeFor(drawing, { fog }), {
        boardId: 'test',
        seed: '',
        game: testGame(),
      });

      expect(built.map.toJSON()).toEqual(legacy.map.toJSON());
      expect(built.map.fogPolicy).toBe(legacy.map.fogPolicy);
      expect(built.descriptor).toEqual({
        kind: 'STATIC',
        id: drawing.id,
        drawingHash: hashStaticDrawing(drawing),
      });
    },
  );

  it.skip('records a trace entry for every placed cell', () => {
    const built = runBoardPipeline(recipeFor(SILESIA_BOARD), {
      boardId: 'test',
      seed: '',
      game: testGame(),
    });

    expect(built.trace.cellCount).toBe(built.map.tiles.length);
    const gate = built.map.tiles.find(
      (tile) => tokenOn(built.map, tile)?.hexobjectKey === HEXOBJECT_KEYS.CAVE_ENTRANCE,
    );
    const stages = built.trace.entriesAt(gate!.coordinates).map((entry) => entry.stage);
    expect(stages).toEqual(['form', 'gates']);
  });

  it.skip('reports measures for silesia from its entrance, with the cave a few steps from the camp', () => {
    const built = runBoardPipeline(
      recipeFor(SILESIA_BOARD, {
        entryObject: HEXOBJECT_KEYS.CAMPING_ENTRANCE,
        stages: {
          form: [{ kind: 'drawing', drawing: SILESIA_BOARD }],
          gates: [{ kind: 'drawing' }],
          objects: [{ kind: 'drawing' }],
        },
      }),
      { boardId: 'test', seed: '', game: testGame() },
    );

    const toCave = built.measures?.stepsToObject[HEXOBJECT_KEYS.CAVE_ENTRANCE];
    expect(toCave).toBeGreaterThanOrEqual(0);
    expect(toCave).toBeLessThanOrEqual(4);
  });

  it('CHECKS:reachable fails the build when the recipe has no entry object', () => {
    expect(() =>
      runBoardPipeline(
        recipeFor(SILESIA_BOARD, {
          entryObject: undefined,
          stages: {
            form: [{ kind: 'drawing', drawing: SILESIA_BOARD }],
            checks: [{ kind: 'reachable' }],
          },
        }),
        { boardId: 'test', seed: '', game: testGame() },
      ),
    ).toThrow(/every attempt failed/);
  });
});

describe('board generation attempts', () => {
  it('CHECKS:reachable reports every forced rejection and the accepted fallback', () => {
    const check = vi.spyOn(checkReachable, 'run').mockReturnValue({ ok: true });
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
      check.mockReturnValueOnce({
        ok: false,
        code: 'ENTRY_NO_FLOOR',
        reason: 'test entry has no passable neighbour',
      });
    }
    const recipe = recipeFor(SILESIA_BOARD);
    try {
      const built = runBoardPipeline(
        {
          ...recipe,
          kind: 'generated',
          version: 1,
          fallbackSeed: 'fallback',
          stages: { ...recipe.stages, checks: [{ kind: 'reachable' }] },
        },
        { boardId: 'test', seed: 'force-fallback', game: testGame() },
      );
      expect(built.descriptor).toMatchObject({ attempt: MAX_ATTEMPTS });
      expect(built).toMatchObject({
        generation: {
          attempts: [
            ...Array.from({ length: MAX_ATTEMPTS }, (_, attempt) => ({
              attempt,
              fallback: false,
              outcome: 'rejected',
              check: 'reachable',
              code: 'ENTRY_NO_FLOOR',
              reason: 'test entry has no passable neighbour',
            })),
            { attempt: MAX_ATTEMPTS, fallback: true, outcome: 'accepted' },
          ],
        },
      });
    } finally {
      check.mockRestore();
    }
  });

  it('CHECKS:reachable retains the terminal fallback rejection on failure', () => {
    const recipe = recipeFor(SILESIA_BOARD);
    expect(() =>
      runBoardPipeline(
        {
          ...recipe,
          fallbackSeed: 'failed-fallback',
          entryObject: undefined,
          stages: { ...recipe.stages, checks: [{ kind: 'reachable' }] },
        },
        { boardId: 'test', seed: 'failed-first-attempt', game: testGame() },
      ),
    ).toThrow(
      expect.objectContaining({
        attempts: [
          expect.objectContaining({ attempt: 0, fallback: false, code: 'NO_ENTRY' }),
          expect.objectContaining({ attempt: 1, fallback: true, code: 'NO_ENTRY' }),
        ],
      }),
    );
  });
});

describe('board recipe validation and assembly', () => {
  it.skip('BOUNDS:wall turns wall cells with no floor beside them into void', () => {
    const drawing: StaticBoardDrawing = {
      id: 'wall-probe',
      dimension: EDimension.EARTH,
      background: '',
      legend: {},
      rows: ['. # ~ # #', ' ~ ~ ~ # #'],
    };
    const wallKey = HEXOBJECT_KEYS.STONE_WALL;
    const built = runBoardPipeline(
      recipeFor(drawing, {
        stages: {
          form: [{ kind: 'drawing', drawing }],
          bounds: [{ kind: 'wall', hexobject: wallKey }],
        },
      }),
      { boardId: 'test', seed: '', game: testGame() },
    );

    const walls = built.map.tiles.filter(
      (tile) => tokenOn(built.map, tile)?.hexobjectKey === wallKey,
    );
    expect(walls.map((tile) => tile.coordinates)).toEqual([{ columnIndex: 1, rowIndex: 0 }]);
  });

  it('rejects an unknown piece kind', () => {
    expect(() =>
      runBoardPipeline(
        recipeFor(SILESIA_BOARD, {
          stages: { form: [{ kind: 'nope' }] },
        }),
        { boardId: 'test', seed: '', game: testGame() },
      ),
    ).toThrow(/no form piece "nope"/);
  });

  it('keeps a frame inside the 18x17 limit', () => {
    expect(() =>
      runBoardPipeline(recipeFor(SILESIA_BOARD, { frame: { columns: 19, rows: 17 } }), {
        boardId: 'test',
        seed: '',
        game: testGame(),
      }),
    ).toThrow();
  });
});

describe('piece RNG streams', () => {
  it('keeps the first occurrence on the historic label and gives repeats their own stream', () => {
    expect(pieceStreamLabel('objects', 'rules', 1)).toBe('objects:rules');
    expect(pieceStreamLabel('objects', 'rules', 2)).toBe('objects:rules#2');
  });

  it('OBJECTS:rules keeps named streams stable when another rules piece is inserted first', () => {
    const rocks = [{ id: 'one-rock', pick: 'rock', count: 1 }];
    const first = { kind: 'rules', streamId: 'first-rules', rules: rocks };
    const second = { kind: 'rules', streamId: 'second-rules', rules: rocks };
    const drawing = recipeFor(SILESIA_BOARD);
    const build = (objects: BoardRecipeInput['stages']['objects']) =>
      runBoardPipeline(
        { ...drawing, stages: { ...drawing.stages, objects } },
        { boardId: 'test', seed: 'named-streams', game: testGame() },
      );
    const run = vi.spyOn(objectsRules, 'run').mockImplementation(() => {});
    try {
      build([first]);
      const original = run.mock.calls[0][2].rng.state.seed;
      run.mockClear();
      build([second, first]);
      const [inserted, unchanged] = run.mock.calls.map(([, , ctx]) => ctx.rng.state.seed);
      expect(unchanged).toBe(original);
      expect(inserted).not.toBe(original);
      expect(() => build([first, { ...second, streamId: first.streamId }])).toThrow(
        /duplicate streamId/,
      );
    } finally {
      run.mockRestore();
    }
  });

  it('rejects duplicate rule ids inside one rules piece', () => {
    expect(() =>
      runBoardPipeline(
        {
          ...recipeFor(SILESIA_BOARD),
          stages: {
            form: [{ kind: 'drawing', drawing: SILESIA_BOARD }],
            objects: [
              {
                kind: 'rules',
                rules: [
                  { id: 'twin', pick: 'rock', count: 1 },
                  { id: 'twin', pick: 'tree', count: 1 },
                ],
              },
            ],
          },
        },
        { boardId: 'test', seed: '', game: testGame() },
      ),
    ).toThrow(/unique/);
  });
});
