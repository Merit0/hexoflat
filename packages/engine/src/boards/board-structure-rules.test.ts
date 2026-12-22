import { describe, expect, it } from 'vitest';
import { buildStaticBoard } from '../board-setup/build-static-board';
import { runBoardPipeline } from '../board-setup/pipeline/run-board-pipeline';
import type { StaticBoardDrawing } from '../content/boards';
import { staticRecipe } from '../content/boards/recipes/static-recipe';
import { SILESIA_BOARD } from '../content/boards/static/silesia';
import { EDimension } from '../dimensions/dimensions';
import { Complexity } from '../enums/complexity';
import HexMapModel, { type ISerializedHexTile } from '../map/models/hex-map-model';
import { HexTileModel } from '../map/models/hex-tile-model';
import { coordinateKey } from '../utils/hex-utils';
import type { BoardWorldDocument } from '../world/board-world-document';
import { testGame } from '../world/game-boards-test-setup';
import { createServerWorld } from '../world/hero-presence-test-setup';
import { NO_GEAR } from '../world/hero-sight-test-setup';
import { openBoard } from '../world/open-board';
import { savedBoardOf } from '../world/saved-board-test-setup';
import { boardDocumentOf } from './board-document';
import type { BoardInvalidCode } from './board-structure';
import type { ExitSide } from './exits';

const IDENTITY = { id: 'board-1', mapId: 'silesia' };
const FRAME = { width: 18, height: 17 };

const invalid = (code: BoardInvalidCode) =>
  expect.objectContaining({ name: 'BoardInvalidError', code }) as Error;

const cellAt = (
  columnIndex: number,
  rowIndex: number,
  mapConnector?: ExitSide,
): ISerializedHexTile => ({ coordinates: { columnIndex, rowIndex }, mapConnector });

function constructed(tiles: readonly ISerializedHexTile[]): HexMapModel {
  return new HexMapModel({
    ...IDENTITY,
    ...FRAME,
    cells: tiles.map((tile) => new HexTileModel(tile)),
  });
}

function withConnector(
  tiles: readonly ISerializedHexTile[],
  at: string,
  mapConnector: ExitSide,
): ISerializedHexTile[] {
  return tiles.map((tile) =>
    coordinateKey(tile.coordinates) === at ? { ...tile, mapConnector } : tile,
  );
}

const silesiaTiles = () => buildStaticBoard(SILESIA_BOARD).map.toJSON().tiles;

describe('REQ-BOARD-STR-01 a cell lies on the 18x17 grid', () => {
  it.each([
    [50, 50],
    [-1, 0],
    [0, -1],
    [18, 0],
    [0, 17],
  ])('REQ-BOARD-STR-01 rejects %i:%i', (columnIndex, rowIndex) => {
    expect(() => constructed([cellAt(columnIndex, rowIndex)])).toThrow(
      invalid('CELL_COORDINATES_INVALID'),
    );
  });

  it.each([
    [0, 0],
    [17, 16],
  ])('REQ-BOARD-STR-01 accepts %i:%i', (columnIndex, rowIndex) => {
    expect(constructed([cellAt(columnIndex, rowIndex)]).cells).toHaveLength(1);
  });
});

describe('REQ-BOARD-STR-02 a coordinate is an integer number', () => {
  const NOT_INDEXES = [1.5, NaN, Infinity, -Infinity, 2 ** 53, '1' as unknown as number];

  it.each(NOT_INDEXES)('REQ-BOARD-STR-02 rejects column %o', (columnIndex) => {
    expect(() => constructed([cellAt(columnIndex, 0)])).toThrow(
      invalid('CELL_COORDINATES_INVALID'),
    );
  });

  it.each(NOT_INDEXES)('REQ-BOARD-STR-02 rejects row %o', (rowIndex) => {
    expect(() => constructed([cellAt(0, rowIndex)])).toThrow(invalid('CELL_COORDINATES_INVALID'));
  });
});

describe('REQ-BOARD-STR-03 a coordinate belongs to one cell', () => {
  it('REQ-BOARD-STR-03 rejects two cells with one coordinate', () => {
    expect(() => constructed([cellAt(3, 4), cellAt(5, 6), cellAt(3, 4)])).toThrow(
      invalid('CELL_DUPLICATE'),
    );
  });
});

describe('REQ-BOARD-STR-04 silesia keeps its connectors on the outermost cells', () => {
  it('REQ-BOARD-STR-04 accepts the original silesia', () => {
    const tiles = silesiaTiles();

    expect(constructed(tiles).toJSON().tiles).toEqual(tiles);
  });

  it('REQ-BOARD-STR-04 rejects silesia with connector E on 5:7', () => {
    const tiles = withConnector(silesiaTiles(), '5:7', 'E');

    expect(() => constructed(tiles)).toThrow(invalid('CONNECTOR_NOT_OUTERMOST'));
  });
});

const INNER_SHAPE = [
  ...[3, 4, 6, 7].map((columnIndex) => cellAt(columnIndex, 5)),
  ...[8, 9, 11, 12].map((rowIndex) => cellAt(10, rowIndex)),
];
const GRID_EDGE_SHAPE = [
  ...[0, 1, 16, 17].map((columnIndex) => cellAt(columnIndex, 7)),
  ...[0, 1, 15, 16].map((rowIndex) => cellAt(5, rowIndex)),
];

describe('REQ-BOARD-STR-05 a gap does not end a row or a column', () => {
  it.each<[ExitSide, string]>([
    ['N', '10:8'],
    ['S', '10:12'],
    ['W', '3:5'],
    ['E', '7:5'],
  ])('REQ-BOARD-STR-05 accepts %s on the outermost cell %s inside the grid', (side, at) => {
    const board = constructed(withConnector(INNER_SHAPE, at, side));

    expect(board.cells).toHaveLength(INNER_SHAPE.length);
  });

  it.each<[ExitSide, string]>([
    ['N', '5:0'],
    ['S', '5:16'],
    ['W', '0:7'],
    ['E', '17:7'],
  ])('REQ-BOARD-STR-05 accepts %s on the outermost cell %s of the grid edge', (side, at) => {
    const board = constructed(withConnector(GRID_EDGE_SHAPE, at, side));

    expect(board.cells).toHaveLength(GRID_EDGE_SHAPE.length);
  });

  it.each<[ExitSide, string]>([
    ['N', '10:11'],
    ['S', '10:9'],
    ['W', '6:5'],
    ['E', '4:5'],
  ])('REQ-BOARD-STR-05 rejects %s on %s, the last cell before the gap', (side, at) => {
    const tiles = withConnector(INNER_SHAPE, at, side);

    expect(() => constructed(tiles)).toThrow(invalid('CONNECTOR_NOT_OUTERMOST'));
  });
});

describe('REQ-BOARD-STR-06 a cell alone in its row and column', () => {
  it.each<ExitSide>(['N', 'S', 'W', 'E'])('REQ-BOARD-STR-06 accepts connector %s', (side) => {
    const board = constructed([cellAt(2, 2), cellAt(8, 9, side), cellAt(12, 14)]);

    expect(board.tileAt({ columnIndex: 8, rowIndex: 9 })?.mapConnector).toBe(side);
  });
});

function drawingOf(rows: string[]): StaticBoardDrawing {
  return { id: 'drawn', dimension: EDimension.EARTH, background: '', legend: {}, rows };
}

function reopened(tiles: ISerializedHexTile[]): HexMapModel {
  const world = createServerWorld('cave', 'cave-1', 'str-seed', 'hero-1', NO_GEAR, testGame());
  const saved = savedBoardOf(world);
  const { board } = saved.document as BoardWorldDocument;
  board.cells = boardDocumentOf({ ...world.map.toJSON(), tiles }).cells;
  return openBoard(
    { kind: 'STORED', ...saved },
    { heroId: 'hero-1', sight: NO_GEAR, game: testGame() },
  ).map;
}

const RAW = { name: '', ...FRAME, complexity: Complexity.NORMAL, background: '' };

const OFF_GRID = {
  code: 'CELL_COORDINATES_INVALID',
  tiles: [cellAt(17, 0), cellAt(18, 0, 'N')],
  rows: [`${'. '.repeat(18)}>`],
} as const;
const INNER_CONNECTOR = {
  code: 'CONNECTOR_NOT_OUTERMOST',
  tiles: [cellAt(1, 0), cellAt(1, 1, 'N')],
  rows: ['. . .', ' . > .', '. . .'],
} as const;

describe.each([OFF_GRID, INNER_CONNECTOR])(
  'REQ-BOARD-STR-07 every path refuses $code',
  ({ code, tiles, rows }) => {
    it('REQ-BOARD-STR-07 the constructor', () => {
      expect(() => constructed(tiles)).toThrow(invalid(code));
    });

    it('REQ-BOARD-STR-07 fromJSON', () => {
      const raw = { ...RAW, tiles: [...tiles] };

      expect(() => HexMapModel.fromJSON(raw, IDENTITY)).toThrow(invalid(code));
    });

    it('REQ-BOARD-STR-07 buildStaticBoard', () => {
      expect(() => buildStaticBoard(drawingOf([...rows]))).toThrow(invalid(code));
    });

    it('REQ-BOARD-STR-07 runBoardPipeline', () => {
      const recipe = staticRecipe(drawingOf([...rows]));

      expect(() => runBoardPipeline(recipe, { boardId: 'drawn', seed: '' })).toThrow(invalid(code));
    });

    it('REQ-BOARD-STR-07 openBoard STORED', () => {
      expect(() => reopened([...tiles])).toThrow(
        expect.objectContaining({ code: 'SAVE_DOCUMENT_INVALID', cause: invalid(code) }),
      );
    });
  },
);

describe('REQ-BOARD-STR-07 a builder never drops a cell', () => {
  it('REQ-BOARD-STR-07 buildStaticBoard refuses a drawing with ground in a 19th column', () => {
    expect(() => buildStaticBoard(drawingOf(['. '.repeat(19)]))).toThrow(
      invalid('CELL_COORDINATES_INVALID'),
    );
  });

  it('REQ-BOARD-STR-07 buildStaticBoard refuses a drawing with ground in an 18th row', () => {
    expect(() => buildStaticBoard(drawingOf(Array.from({ length: 18 }, () => '.')))).toThrow(
      invalid('CELL_COORDINATES_INVALID'),
    );
  });
});

describe('REQ-BOARD-STR-08 the order of cells does not matter', () => {
  it('REQ-BOARD-STR-08 accepts reversed silesia', () => {
    const tiles = silesiaTiles().reverse();

    expect(constructed(tiles).cells).toHaveLength(tiles.length);
  });

  it.each<[BoardInvalidCode, ISerializedHexTile[]]>([
    ['CELL_COORDINATES_INVALID', [cellAt(0, 0), cellAt(18, 0)]],
    ['CELL_DUPLICATE', [cellAt(0, 0), cellAt(1, 0), cellAt(0, 0)]],
    ['CONNECTOR_NOT_OUTERMOST', [cellAt(0, 0, 'E'), cellAt(1, 0)]],
  ])('REQ-BOARD-STR-08 rejects %s in both orders', (code, tiles) => {
    expect(() => constructed(tiles)).toThrow(invalid(code));
    expect(() => constructed([...tiles].reverse())).toThrow(invalid(code));
  });
});

describe('REQ-BOARD-STR-09 a failed construction leaves its source alone', () => {
  const sourceCells = () =>
    [cellAt(0, 0, 'E'), cellAt(1, 0)].map((geometry) => new HexTileModel(geometry));
  const build = (cells: readonly HexTileModel[]) => () =>
    new HexMapModel({ ...IDENTITY, ...FRAME, cells });

  it('REQ-BOARD-STR-09 the source data is unchanged', () => {
    const cells = sourceCells();

    expect(build(cells)).toThrow(invalid('CONNECTOR_NOT_OUTERMOST'));

    expect(cells).toStrictEqual(sourceCells());
  });

  it('REQ-BOARD-STR-09 the source data is not frozen', () => {
    const cells = sourceCells();

    expect(build(cells)).toThrow(invalid('CONNECTOR_NOT_OUTERMOST'));

    expect(Object.isFrozen(cells)).toBe(false);
    expect(Object.isFrozen(cells[0])).toBe(false);
    expect(Object.isFrozen(cells[0].coordinates)).toBe(false);
  });
});
