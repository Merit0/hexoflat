import { describe, expect, it } from 'vitest';
import { drawnBoard } from '../board-setup/drawn-board-test-setup';
import { runBoardPipeline } from '../board-setup/pipeline/run-board-pipeline';
import { CAVE_MODEL } from '../content/boards/models/cave';
import { SILESIA_BOARD } from '../content/boards/static/silesia';
import HexMapModel, { type ISerializedHexMap } from '../map/models/hex-map-model';
import { HexTileModel } from '../map/models/hex-tile-model';
import { testGame } from '../world/game-boards-test-setup';
import { createServerWorld } from '../world/hero-presence-test-setup';
import { NO_GEAR } from '../world/hero-sight-test-setup';
import { openBoard } from '../world/open-board';
import { savedBoardOf } from '../world/saved-board-test-setup';
import type { BoardWorldDocument } from '../world/board-world-document';
import type { BoardId } from './board-id';
import { assembleHexMapModel, type AssembledCell } from './hex-map-assembly';

const ORIGIN = { columnIndex: 0, rowIndex: 0 };
const ELSEWHERE = { columnIndex: 9, rowIndex: 9 };

const sourceCells = () => [
  {
    coordinates: { columnIndex: 0, rowIndex: 0 },
    cellType: 'water' as const,
    mapConnector: undefined,
  },
  {
    coordinates: { columnIndex: 1, rowIndex: 0 },
    cellType: 'ground' as const,
    mapConnector: 'N' as const,
  },
];

function boardOf(cells: readonly HexTileModel[], id = 'own'): HexMapModel {
  return new HexMapModel({ id, mapId: 'own-map', width: 2, height: 1, cells });
}

interface BuiltBoard {
  readonly board: HexMapModel;
  readonly changeSource: () => void;
}

function builtDirectly(): BuiltBoard {
  const cells = sourceCells();
  return {
    board: boardOf(cells),
    changeSource: () => {
      Object.assign(cells[0].coordinates, ELSEWHERE);
      Object.assign(cells[1], { cellType: 'oil', mapConnector: 'S' });
      cells.pop();
    },
  };
}

function restoredFromJson(): BuiltBoard {
  const raw: ISerializedHexMap = boardOf(sourceCells()).toJSON();
  return {
    board: HexMapModel.fromJSON(raw, { id: 'own', mapId: 'own-map' }),
    changeSource: () => {
      Object.assign(raw.tiles[0].coordinates, ELSEWHERE);
      Object.assign(raw.tiles[1], { cellType: 'oil', mapConnector: 'S' });
      raw.tiles.pop();
    },
  };
}

function assembled(): BuiltBoard {
  const drawn: AssembledCell = { exists: true, cellType: 'water' };
  const cells: [string, AssembledCell][] = [
    ['0:0', drawn],
    ['1:0', drawn],
  ];
  const board = assembleHexMapModel({
    boardId: 'own',
    mapId: 'own-map',
    boardColumns: 2,
    boardRows: 1,
    background: 'ground.png',
    cells,
  });
  return {
    board,
    changeSource: () => {
      Object.assign(drawn, { exists: false, cellType: 'oil', mapConnector: 'S' });
      cells[0][0] = '9:9';
      cells.pop();
    },
  };
}

function builtFromDrawing(): BuiltBoard {
  const drawing = { ...SILESIA_BOARD, rows: [...SILESIA_BOARD.rows] };
  return {
    board: drawnBoard(drawing).map,
    changeSource: () => void drawing.rows.fill(''),
  };
}

function generated(): BuiltBoard {
  const recipe = structuredClone(CAVE_MODEL);
  return {
    board: runBoardPipeline(recipe, { boardId: 'own', mapId: 'cave', seed: 'own-seed' }).map,
    changeSource: () => {
      Object.assign(recipe, { background: 'changed.png' });
      Object.assign(recipe.stages, { form: [] });
    },
  };
}

function reopened(): BuiltBoard {
  const world = createServerWorld('cave', 'own', 'own-seed', 'hero-1', NO_GEAR, testGame());
  const saved = savedBoardOf(world);
  const { board } = saved.document as BoardWorldDocument;
  const context = { heroId: 'hero-1', sight: NO_GEAR, game: testGame() };
  return {
    board: openBoard({ kind: 'STORED', ...saved }, context).map,
    changeSource: () => {
      Object.assign(Object.values(board.cells)[0], { cellType: 'oil', mapConnector: 'S' });
      Object.assign(board, { cells: {} });
    },
  };
}

const PATHS: [string, () => BuiltBoard][] = [
  ['HexMapModel', builtDirectly],
  ['HexMapModel.fromJSON', restoredFromJson],
  ['assembleHexMapModel', assembled],
  ['runBoardPipeline from a drawing', builtFromDrawing],
  ['runBoardPipeline from a recipe', generated],
  ['openBoard STORED', reopened],
];

const WRITES: [string, (board: HexMapModel) => void][] = [
  ['the board', (board) => Object.assign(board, { id: '' })],
  ['the cells array', (board) => (board.cells as HexTileModel[]).pop()],
  ['a cell', (board) => Object.assign(board.cells[0], { cellType: 'oil' })],
  ['the coordinates', (board) => Object.assign(board.cells[0].coordinates, ELSEWHERE)],
  ['a connector', (board) => Object.assign(board.cells[0], { mapConnector: 'S' })],
];

describe('REQ-BOARD-OWN a board owns immutable cells', () => {
  it('REQ-BOARD-OWN-01 a changed source coordinate leaves the board unchanged', () => {
    const cells = sourceCells();
    const board = boardOf(cells);

    cells[0].coordinates.columnIndex = 9;

    expect(board.cells[0].coordinates).toEqual(ORIGIN);
  });

  it('REQ-BOARD-OWN-01 a changed source cell type leaves the board unchanged', () => {
    const cells = sourceCells();
    const board = boardOf(cells);

    Object.assign(cells[0], { cellType: 'oil' });

    expect(board.cells[0].cellType).toBe('water');
  });

  it('REQ-BOARD-OWN-01 a changed source connector leaves the board unchanged', () => {
    const cells = sourceCells();
    const board = boardOf(cells);

    Object.assign(cells[1], { mapConnector: 'S' });

    expect(board.cells[1].mapConnector).toBe('N');
  });

  it('REQ-BOARD-OWN-01 a changed source array leaves the board unchanged', () => {
    const cells = sourceCells();
    const board = boardOf(cells);

    cells.pop();

    expect(board.cells).toHaveLength(2);
  });

  it('REQ-BOARD-OWN-02 two boards of one source share no object', () => {
    const cells = sourceCells();
    const first = boardOf(cells, 'first');
    const second = boardOf(cells, 'second');

    expect(second.cells).toEqual(first.cells);
    expect(second.cells).not.toBe(first.cells);
    expect(second.cells[0]).not.toBe(first.cells[0]);
    expect(second.cells[1]).not.toBe(first.cells[1]);
    expect(second.cells[0].coordinates).not.toBe(first.cells[0].coordinates);
    expect(second.cells[1].coordinates).not.toBe(first.cells[1].coordinates);
  });

  it('REQ-BOARD-OWN-04 an undeclared source field is absent from the built cell', () => {
    const coordinates = { ...ORIGIN, tokenIds: ['t1'] };
    const cell = { coordinates, cellType: 'water' as const, mapConnector: undefined, tokenIds: [] };

    const board = boardOf([cell]);

    expect(board.cells[0]).not.toHaveProperty('tokenIds');
    expect(board.cells[0].coordinates).not.toHaveProperty('tokenIds');
  });

  it('REQ-BOARD-OWN-05 a larger board of an existing board leaves that board alone', () => {
    const small = boardOf(sourceCells(), 'small');
    const before = small.toJSON();
    const added = new HexTileModel({ coordinates: { columnIndex: 2, rowIndex: 0 } });

    const large = new HexMapModel({
      id: 'large',
      mapId: 'own-map',
      width: 3,
      height: 1,
      cells: [...small.cells, added],
    });

    expect(large.toJSON().tiles.slice(0, 2)).toEqual(before.tiles);
    expect(large.cells[0]).not.toBe(small.cells[0]);
    expect(large.cells[0].coordinates).not.toBe(small.cells[0].coordinates);
    expect(large.cells[1]).not.toBe(small.cells[1]);
    expect(large.cells[1].coordinates).not.toBe(small.cells[1].coordinates);
    expect(small.toJSON()).toEqual(before);
  });

  it('REQ-BOARD-OWN-06 the types refuse an assignment at every level', () => {
    const board = boardOf(sourceCells());

    // @ts-expect-error REQ-BOARD-OWN-06
    expect(() => (board.id = 'other' as BoardId)).toThrow(TypeError);
    // @ts-expect-error REQ-BOARD-OWN-06
    expect(() => (board.cells = [])).toThrow(TypeError);
    // @ts-expect-error REQ-BOARD-OWN-06
    expect(() => (board.cells[0] = board.cells[1])).toThrow(TypeError);
    // @ts-expect-error REQ-BOARD-OWN-06
    expect(() => (board.cells[0].coordinates = ELSEWHERE)).toThrow(TypeError);
    // @ts-expect-error REQ-BOARD-OWN-06
    expect(() => (board.cells[0].cellType = 'oil')).toThrow(TypeError);
    // @ts-expect-error REQ-BOARD-OWN-06
    expect(() => (board.cells[0].mapConnector = 'S')).toThrow(TypeError);
    // @ts-expect-error REQ-BOARD-OWN-06
    expect(() => (board.cells[0].coordinates.columnIndex = 9)).toThrow(TypeError);
  });

  it('REQ-BOARD-OWN-07 construction leaves the source as it was', () => {
    const cells = sourceCells();

    boardOf(cells);

    expect(cells).toStrictEqual(sourceCells());
  });

  it('REQ-BOARD-OWN-07 the source stays mutable after construction', () => {
    const cells = [new HexTileModel({ coordinates: ORIGIN })];

    boardOf(cells);

    expect(Object.isFrozen(cells)).toBe(false);
    expect(Object.isFrozen(cells[0])).toBe(false);
    expect(Object.isFrozen(cells[0].coordinates)).toBe(false);
  });

  it('REQ-BOARD-OWN-09 a changed toJSON output leaves the board unchanged', () => {
    const board = boardOf(sourceCells());
    const before = JSON.stringify(board);
    const json = board.toJSON();

    Object.assign(json.tiles[0].coordinates, ELSEWHERE);
    Object.assign(json.tiles[1], { cellType: 'oil', mapConnector: 'S' });
    json.tiles.pop();
    json.name = 'changed';

    expect(JSON.stringify(board)).toBe(before);
  });

  it('REQ-BOARD-OWN-10 repeated reads of one coordinate return the same cell', () => {
    const board = boardOf(sourceCells());

    expect(board.tileAt({ ...ORIGIN })).toBe(board.tileAt({ ...ORIGIN }));
    expect(board.tileAt(ORIGIN)).toBe(board.cells[0]);
  });
});

describe.each(PATHS)('REQ-BOARD-OWN-08 a board built by %s', (_, build) => {
  it('REQ-BOARD-OWN-08 stays unchanged when its source changes', () => {
    const { board, changeSource } = build();
    const before = JSON.stringify(board);

    changeSource();

    expect(JSON.stringify(board)).toBe(before);
  });

  it.each(WRITES)('REQ-BOARD-OWN-03 REQ-BOARD-OWN-08 refuses a write to %s', (_level, write) => {
    const { board } = build();

    expect(() => write(board)).toThrow(TypeError);
  });
});
