import { describe, expect, it, vi } from 'vitest';
import { drawnBoard } from '../board-setup/drawn-board-test-setup';
import { SILESIA_BOARD } from '../content/boards/static/silesia';
import HexMapModel, { type BoardSpec, type ISerializedHexTile } from '../map/models/hex-map-model';
import { createSeededRandom } from '../utils/random-seeded';
import { anyFreeCell } from '../world/cell-entry';
import type { BoardInvalidCode } from './board-structure';
import { OPPOSITE_SIDE } from './exits';

const IDENTITY = { id: 'board-1', mapId: 'silesia' };
const ORIGIN = { columnIndex: 0, rowIndex: 0 };
const OFF_GRID = { columnIndex: 50, rowIndex: -3 };

const invalid = (code: BoardInvalidCode) =>
  expect.objectContaining({ name: 'BoardInvalidError', code }) as Error;

const constructed = (spec: object) => new HexMapModel({ ...IDENTITY, ...spec } as BoardSpec);
const restored = (spec: object) => {
  const { cells, ...identity } = { ...IDENTITY, ...spec } as BoardSpec;
  return HexMapModel.fromJSON({ cells: cells as ISerializedHexTile[] }, identity);
};

const PATHS: [string, (spec: object) => HexMapModel][] = [
  ['the constructor', constructed],
  ['fromJSON', restored],
];

const changing = <T>(first: T, later: T) =>
  vi.fn<() => T>().mockReturnValueOnce(first).mockReturnValue(later);

describe('REQ-BOARD-CTOR-01 a board checks the data it owns', () => {
  it('REQ-BOARD-CTOR-01 a changing coordinates getter cannot move a cell off the grid', () => {
    const coordinates = changing(ORIGIN, OFF_GRID);
    const cell = {
      get coordinates() {
        return coordinates();
      },
    };

    const board = constructed({ cells: [cell] });

    expect(board.cells[0].coordinates).toEqual(ORIGIN);
  });

  it('REQ-BOARD-CTOR-01 a changing index getter cannot move a cell off the grid', () => {
    const columnIndex = changing(0, 50);
    const coordinates = {
      rowIndex: 0,
      get columnIndex() {
        return columnIndex();
      },
    };

    const board = constructed({ cells: [{ coordinates }] });

    expect(board.cells[0].coordinates).toEqual(ORIGIN);
  });

  it('REQ-BOARD-CTOR-01 a changing cells getter cannot add a duplicate', () => {
    const cells = changing(
      [{ coordinates: ORIGIN }],
      [{ coordinates: ORIGIN }, { coordinates: ORIGIN }],
    );
    const spec: BoardSpec = {
      ...IDENTITY,
      get cells() {
        return cells() as BoardSpec['cells'];
      },
    };

    const board = new HexMapModel(spec);

    expect(board.cells).toHaveLength(1);
  });
});

describe.each(PATHS)('REQ-BOARD-CTOR-02 %s requires a map id', (_, build) => {
  it.each(['', undefined, null, 42, {}])('REQ-BOARD-CTOR-02 rejects %o', (mapId) => {
    expect(() => build({ mapId, cells: [] })).toThrow(invalid('BOARD_MAP_ID_INVALID'));
  });
});

describe.each(PATHS)('REQ-BOARD-CTOR-03 %s refuses missing data', (_, build) => {
  it('REQ-BOARD-CTOR-03 cell type null is unknown', () => {
    const cells = [{ coordinates: ORIGIN, cellType: null }];

    expect(() => build({ cells })).toThrow(invalid('CELL_TYPE_UNKNOWN'));
  });

  it('REQ-BOARD-CTOR-03 an undefined cell type is ground', () => {
    const cells = [{ coordinates: ORIGIN, cellType: undefined }];

    expect(build({ cells }).cells[0].cellType).toBe('ground');
  });

  it.each([undefined, null, {}])('REQ-BOARD-CTOR-03 rejects cells %o', (cells) => {
    expect(() => build({ cells })).toThrow(invalid('BOARD_CELLS_INVALID'));
  });

  it.each([
    ['an undefined cell', [undefined]],
    ['a null cell', [null]],
    ['a hole in the array', new Array(1)],
    ['a cell without coordinates', [{}]],
    ['null coordinates', [{ coordinates: null }]],
    ['empty coordinates', [{ coordinates: {} }]],
  ])('REQ-BOARD-CTOR-03 rejects %s', (_case, cells) => {
    expect(() => build({ cells })).toThrow(invalid('CELL_COORDINATES_INVALID'));
  });
});

describe('REQ-BOARD-CTOR-04 the order of the input does not matter', () => {
  const original = drawnBoard(SILESIA_BOARD).map;
  const identity = { id: original.id, mapId: original.mapId };
  const { cells } = original.toJSON();

  it.each([
    ['reversed', [...cells].reverse()],
    ['rotated', [...cells.slice(7), ...cells.slice(0, 7)]],
  ])('REQ-BOARD-CTOR-04 %s cells give the same JSON', (_, reordered) => {
    const board = new HexMapModel({ ...identity, cells: reordered });

    expect(JSON.stringify(board)).toBe(JSON.stringify(original));
  });

  it('REQ-BOARD-CTOR-04 cells are in reading order', () => {
    const at = (columnIndex: number, rowIndex: number) => ({
      coordinates: { columnIndex, rowIndex },
    });

    const board = constructed({ cells: [at(2, 1), at(10, 0), at(0, 1), at(2, 0)] });

    expect(board.toJSON().cells).toEqual([at(2, 0), at(10, 0), at(0, 1), at(2, 1)]);
  });

  it.each(['seed-1', 'seed-2', 'seed-3'])(
    'REQ-BOARD-CTOR-04 anyFreeCell with %s picks one cell on a new and a restored board',
    (seed) => {
      const reordered = HexMapModel.fromJSON({ cells: [...cells].reverse() }, identity);

      expect(anyFreeCell(reordered, createSeededRandom({ seed, counter: 0 }))).toEqual(
        anyFreeCell(original, createSeededRandom({ seed, counter: 0 })),
      );
    },
  );
});

describe('REQ-BOARD-CTOR-05 the opposite sides are fixed', () => {
  it('REQ-BOARD-CTOR-05 writing to OPPOSITE_SIDE throws TypeError', () => {
    // @ts-expect-error REQ-BOARD-CTOR-05
    expect(() => (OPPOSITE_SIDE.N = 'E')).toThrow(TypeError);
  });
});
