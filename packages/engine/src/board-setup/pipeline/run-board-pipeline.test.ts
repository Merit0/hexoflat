import { coordinateKey } from '../../utils/hex-utils';
import { fogPolicyOf } from '../board-fog-policy';
import { EDimension } from '../../dimensions/dimensions';
import { describe, expect, it, vi } from 'vitest';
import { buildStaticBoard } from '../build-static-board';
import { SILESIA_BOARD } from '../../content/boards/static/silesia';
import { CAMPING_BOARD } from '../../content/boards/static/camping';
import type { BoardRecipeInput } from '../../content/boards/recipe-schema';
import type { StaticBoardDrawing } from '../../content/boards/schemas';
import { staticRecipe } from '../../content/boards/recipes/static-recipe';
import { hashStaticDrawing } from '../drawing-hash';
import { formBlobs } from '../../board-creator/pieces/blobs';
import { checkShape } from '../../board-creator/pieces/shape';
import { CAVE_MODEL } from '../../content/boards/models/cave';
import { BoardPipelineError, MAX_ATTEMPTS, runBoardPipeline } from './run-board-pipeline';
import { pieceStreamLabel } from '../../board-creator/piece-stream';

function recipeFor(
  drawing: StaticBoardDrawing,
  extra: Partial<BoardRecipeInput> = {},
): BoardRecipeInput {
  return {
    ...staticRecipe(drawing, { fog: 'SIGHT' }),
    ...extra,
  };
}

describe('runBoardPipeline', () => {
  it.each([
    ['silesia', SILESIA_BOARD, 'SIGHT' as const],
    ['camping', CAMPING_BOARD, 'NONE' as const],
  ])('FORM:drawing rebuilds %s exactly like buildStaticBoard', (_name, drawing, fog) => {
    const legacy = buildStaticBoard(drawing, fogPolicyOf(fog));
    const built = runBoardPipeline(recipeFor(drawing, { fog }), {
      boardId: 'test',
      seed: '',
    });

    expect(built.map.toJSON()).toEqual(legacy.map.toJSON());
    expect(built.map.fogPolicy).toBe(legacy.map.fogPolicy);
    expect(built.descriptor).toEqual({
      kind: 'STATIC',
      id: drawing.id,
      drawingHash: hashStaticDrawing(drawing),
    });
  });

  it('records a trace entry for every cell', () => {
    const built = runBoardPipeline(recipeFor(SILESIA_BOARD), {
      boardId: 'test',
      seed: '',
    });

    expect(built.trace.cellCount).toBe(built.map.cells.length);
    const untraced = built.map.cells.filter(
      (tile) => built.trace.entriesAt(tile.coordinates)[0]?.stage !== 'form',
    );
    expect(untraced).toEqual([]);
  });
});

describe('board generation attempts', () => {
  const rooms = (minRegions: number): BoardRecipeInput => ({
    ...CAVE_MODEL,
    stages: { ...CAVE_MODEL.stages, checks: [{ kind: 'shape', minRegions }] },
  });

  it('CHECKS:shape reports every rejection and the accepted fallback', () => {
    const check = vi.spyOn(checkShape, 'run').mockReturnValue({ ok: true });
    const rejection = { ok: false, code: 'TOO_FEW_REGIONS', reason: 'test shape' } as const;
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1)
      check.mockReturnValueOnce(rejection);
    try {
      const { descriptor, generation } = runBoardPipeline(CAVE_MODEL, {
        boardId: 'test',
        seed: 'force-fallback',
      });

      expect(descriptor).toMatchObject({ attempt: MAX_ATTEMPTS });
      expect(generation!.attempts).toEqual([
        ...Array.from({ length: MAX_ATTEMPTS }, (_, attempt) => ({
          attempt,
          fallback: false,
          outcome: 'rejected',
          check: 'shape',
          code: 'TOO_FEW_REGIONS',
          reason: 'test shape',
        })),
        { attempt: MAX_ATTEMPTS, fallback: true, outcome: 'accepted' },
      ]);
    } finally {
      check.mockRestore();
    }
  });

  it('CHECKS:shape keeps the rejection of the fallback when no attempt passes', () => {
    let failure: unknown;
    try {
      runBoardPipeline(rooms(20), { boardId: 'test', seed: 'never' });
    } catch (error) {
      failure = error;
    }

    expect(failure).toBeInstanceOf(BoardPipelineError);
    const { attempts } = failure as BoardPipelineError;
    expect(attempts).toHaveLength(MAX_ATTEMPTS + 1);
    expect(attempts.at(-1)).toMatchObject({ fallback: true, code: 'TOO_FEW_REGIONS' });
  });
});

describe('board recipe validation and assembly', () => {
  it('BOUNDS:wall turns wall cells with no floor beside them into void', () => {
    const drawing: StaticBoardDrawing = {
      id: 'wall-probe',
      dimension: EDimension.EARTH,
      background: '',
      legend: {},
      rows: ['. # ~ # #', ' ~ ~ ~ # #'],
    };
    const built = runBoardPipeline(
      recipeFor(drawing, {
        stages: {
          form: [{ kind: 'drawing', drawing }],
          bounds: [{ kind: 'wall' }],
        },
      }),
      { boardId: 'test', seed: '' },
    );

    const kept = built.map.cells.map(({ coordinates }) => coordinateKey(coordinates));
    expect(kept).toEqual(['0:0', '1:0']);
  });

  it('rejects an unknown piece kind', () => {
    expect(() =>
      runBoardPipeline(
        recipeFor(SILESIA_BOARD, {
          stages: { form: [{ kind: 'nope' }] },
        }),
        { boardId: 'test', seed: '' },
      ),
    ).toThrow(/no form piece "nope"/);
  });

  it('keeps a frame inside the 18x17 limit', () => {
    expect(() =>
      runBoardPipeline(recipeFor(SILESIA_BOARD, { frame: { columns: 19, rows: 17 } }), {
        boardId: 'test',
        seed: '',
      }),
    ).toThrow();
  });
});

describe('piece RNG streams', () => {
  it('keeps the first occurrence on the historic label and gives repeats their own stream', () => {
    expect(pieceStreamLabel('form', 'blobs', 1)).toBe('form:blobs');
    expect(pieceStreamLabel('form', 'blobs', 2)).toBe('form:blobs#2');
  });

  it('FORM:blobs with a named stream keeps its rooms when another piece is inserted first', () => {
    const blobs = { ...CAVE_MODEL.stages.form[0], streamId: 'rooms' };
    const run = vi.spyOn(formBlobs, 'run').mockImplementation(() => {});
    const seedsOf = (form: BoardRecipeInput['stages']['form']) => {
      run.mockClear();
      const stages = { ...CAVE_MODEL.stages, form, checks: [] };
      runBoardPipeline({ ...CAVE_MODEL, stages }, { boardId: 'test', seed: 'named' });
      return run.mock.calls.map(([, , { rng }]) => rng.state.seed);
    };
    try {
      const [original] = seedsOf([blobs]);
      const [inserted, unchanged] = seedsOf([{ ...blobs, streamId: 'extra' }, blobs]);

      expect(unchanged).toBe(original);
      expect(inserted).not.toBe(original);
    } finally {
      run.mockRestore();
    }
  });

  it('refuses the same stream name twice for one piece kind', () => {
    const blobs = { ...CAVE_MODEL.stages.form[0], streamId: 'rooms' };
    const stages = { ...CAVE_MODEL.stages, form: [blobs, blobs] };
    expect(() =>
      runBoardPipeline({ ...CAVE_MODEL, stages }, { boardId: 'test', seed: 'twice' }),
    ).toThrow(/duplicate streamId/);
  });
});
