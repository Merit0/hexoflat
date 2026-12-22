import { coordinateKey } from '../../utils/hex-utils';
import { fogPolicyOf } from '../board-fog-policy';
import { EDimension } from '../../dimensions/dimensions';
import { describe, expect, it, vi } from 'vitest';
import { BOARD_COLUMNS, BOARD_ROWS } from '../../boards/board-size';
import { parseBoardRows } from '../../boards/board-rows';
import { DEFAULT_CELL_TYPE } from '../../boards/cell-type';
import { terrainFromSymbol } from '../../boards/terrain';
import { drawnBoard } from '../drawn-board-test-setup';
import { SILESIA_BOARD } from '../../content/boards/static/silesia';
import { SILESIA_NORTH_BOARD } from '../../content/boards/static/silesia-north';
import { CAMPING_BOARD } from '../../content/boards/static/camping';
import { DELVE_CAVE_MODEL } from '../../content/boards/models/delve-cave';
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

function drawnCellTypes({ rows }: StaticBoardDrawing): [string, string][] {
  return parseBoardRows(rows).flatMap((row, rowIndex) =>
    row.flatMap((symbol, columnIndex): [string, string][] =>
      symbol === '~'
        ? []
        : [
            [
              coordinateKey({ columnIndex, rowIndex }),
              terrainFromSymbol(symbol) ?? DEFAULT_CELL_TYPE,
            ],
          ],
    ),
  );
}

describe('runBoardPipeline', () => {
  it.each([
    ['silesia', SILESIA_BOARD, 'SIGHT' as const],
    ['camping', CAMPING_BOARD, 'NONE' as const],
  ])('FORM:drawing RELIEF:drawing builds %s cell for cell as drawn', (_name, drawing, fog) => {
    const built = runBoardPipeline(recipeFor(drawing, { fog }), {
      boardId: 'test',
      mapId: 'test',
      seed: '',
    });

    expect(
      built.map.cells.map(({ coordinates, cellType }) => [coordinateKey(coordinates), cellType]),
    ).toEqual(drawnCellTypes(drawing));
    expect(built.map.background).toBe(drawing.background);
    expect(built.map.fogPolicy).toBe(fogPolicyOf(fog));
    expect(built.descriptor).toEqual({
      kind: 'STATIC',
      id: drawing.id,
      drawingHash: hashStaticDrawing(drawing),
    });
  });

  it.each([
    [
      'silesia',
      SILESIA_BOARD,
      ['8:0 N', '0:7 W', '17:7 E', '0:8 W', '17:8 E', '0:9 W', '17:9 E', '8:16 S'],
    ],
    ['silesia-north', SILESIA_NORTH_BOARD, ['8:16 S']],
  ])('GATES:exits puts the connectors of %s on the drawn arrows', (_name, drawing, connectors) => {
    const { map } = drawnBoard(drawing);

    expect(
      map.cells
        .filter(({ mapConnector }) => mapConnector)
        .map(({ coordinates, mapConnector }) => `${coordinateKey(coordinates)} ${mapConnector}`),
    ).toEqual(connectors);
  });

  it('frames silesia with impassable mountains: almost the whole 18x17 frame is tiles and the corners are empty', () => {
    const { map } = drawnBoard(SILESIA_BOARD);
    const byKey = new Map(map.cells.map((tile) => [coordinateKey(tile.coordinates), tile]));

    expect(map.width).toBe(BOARD_COLUMNS);
    expect(map.height).toBe(BOARD_ROWS);
    expect(map.cells.length).toBeGreaterThan(BOARD_COLUMNS * BOARD_ROWS * 0.9);
    expect(map.cells.length).toBeLessThan(BOARD_COLUMNS * BOARD_ROWS);
    for (const corner of [
      { columnIndex: 0, rowIndex: 0 },
      { columnIndex: BOARD_COLUMNS - 1, rowIndex: 0 },
      { columnIndex: 0, rowIndex: BOARD_ROWS - 1 },
      { columnIndex: BOARD_COLUMNS - 1, rowIndex: BOARD_ROWS - 1 },
    ]) {
      expect(byKey.has(coordinateKey(corner)), 'corner should be empty').toBe(false);
    }
  });

  it('turns the drawn mountains and water of silesia into terrain', () => {
    const { map } = drawnBoard(SILESIA_BOARD);

    expect(map.cells.some((tile) => tile.cellType === 'mountain')).toBe(true);
    expect(map.cells.some((tile) => tile.cellType === 'water')).toBe(true);
  });

  it('records a trace entry for every cell', () => {
    const built = runBoardPipeline(recipeFor(SILESIA_BOARD), {
      boardId: 'test',
      mapId: 'test',
      seed: '',
    });

    expect(built.trace.cellCount).toBe(built.map.cells.length);
    const untraced = built.map.cells.filter(
      (tile) => built.trace.entriesAt(tile.coordinates)[0]?.stage !== 'form',
    );
    expect(untraced).toEqual([]);
  });
});

describe('REQ-BOARD-MAP-04 the caller names the map that owns the board', () => {
  const builtFor = (mapId: string, recipe: BoardRecipeInput = DELVE_CAVE_MODEL) =>
    runBoardPipeline(recipe, { boardId: 'level', mapId, seed: 'shared' }).map;

  it('REQ-BOARD-MAP-04 one level recipe gives each board the given map id', () => {
    expect([builtFor('cave').mapId, builtFor('silesia').mapId]).toEqual(['cave', 'silesia']);
  });

  it('REQ-BOARD-MAP-04 the boards of two maps have equal cells and share none', () => {
    const cave = builtFor('cave');
    const silesia = builtFor('silesia');

    expect(silesia.cells).toEqual(cave.cells);
    expect(silesia.cells.filter((cell) => cave.cells.includes(cell))).toEqual([]);
  });

  it('REQ-BOARD-MAP-04 building leaves the recipe unchanged', () => {
    const recipe = structuredClone(DELVE_CAVE_MODEL);

    builtFor('cave', recipe);

    expect(recipe).toStrictEqual(DELVE_CAVE_MODEL);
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
        mapId: 'cave',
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
      runBoardPipeline(rooms(20), { boardId: 'test', mapId: 'cave', seed: 'never' });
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
      { boardId: 'test', mapId: 'test', seed: '' },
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
        { boardId: 'test', mapId: 'test', seed: '' },
      ),
    ).toThrow(/no form piece "nope"/);
  });

  it('keeps a frame inside the 18x17 limit', () => {
    expect(() =>
      runBoardPipeline(recipeFor(SILESIA_BOARD, { frame: { columns: 19, rows: 17 } }), {
        boardId: 'test',
        mapId: 'test',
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
      runBoardPipeline(
        { ...CAVE_MODEL, stages },
        { boardId: 'test', mapId: 'cave', seed: 'named' },
      );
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
      runBoardPipeline(
        { ...CAVE_MODEL, stages },
        { boardId: 'test', mapId: 'cave', seed: 'twice' },
      ),
    ).toThrow(/duplicate streamId/);
  });
});
