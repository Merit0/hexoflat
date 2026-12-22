import { describe, expect, it } from 'vitest';
import { cellIndexOf, neighbourCells, type BoardCell } from './board-queries';

type At = readonly [columnIndex: number, rowIndex: number];

const EVEN_ROW_OFFSETS: readonly At[] = [
  [1, 0],
  [-1, 0],
  [0, -1],
  [-1, -1],
  [0, 1],
  [-1, 1],
];
const ODD_ROW_OFFSETS: readonly At[] = [
  [1, 0],
  [-1, 0],
  [1, -1],
  [0, -1],
  [1, 1],
  [0, 1],
];

const FULL_GRID: readonly At[] = Array.from({ length: 306 }, (_, index): At => [
  index % 18,
  Math.floor(index / 18),
]);

const cellOf = ([columnIndex, rowIndex]: At, cellType: BoardCell['cellType'] = 'ground') => ({
  coordinates: { columnIndex, rowIndex },
  cellType,
});

const neighboursIn = (cells: readonly BoardCell[], [columnIndex, rowIndex]: At): At[] =>
  neighbourCells(cellIndexOf({ cells }), { columnIndex, rowIndex }).map(({ coordinates }): At => [
    coordinates.columnIndex,
    coordinates.rowIndex,
  ]);

const isInGrid = ([column, row]: At) => column >= 0 && column < 18 && row >= 0 && row < 17;

const oracleNeighbours = ([column, row]: At): At[] =>
  (row % 2 === 0 ? EVEN_ROW_OFFSETS : ODD_ROW_OFFSETS)
    .map(([byColumn, byRow]): At => [column + byColumn, row + byRow])
    .filter(isInGrid);

const GRID_CELLS = FULL_GRID.map((at) => cellOf(at));
const LINKS = FULL_GRID.flatMap((from) =>
  neighboursIn(GRID_CELLS, from).map((to) => ({ from, to })),
);
const linkKeys = (links: readonly { from: At; to: At }[]) =>
  links.map(({ from, to }) => `${from.join(':')}>${to.join(':')}`).sort();

describe('REQ-BOARD-NBR-01 neighbours on the full 18x17 grid', () => {
  it('REQ-BOARD-NBR-01 every cell lists the neighbours of the row offset table', () => {
    const expected = FULL_GRID.flatMap((from) =>
      oracleNeighbours(from).map((to) => ({ from, to })),
    );

    expect(linkKeys(LINKS)).toEqual(linkKeys(expected));
  });

  it('REQ-BOARD-NBR-01 the grid has 1698 directed links without duplicates', () => {
    expect(LINKS).toHaveLength(1698);
    expect(new Set(linkKeys(LINKS)).size).toBe(1698);
  });

  it('REQ-BOARD-NBR-01 no cell is its own neighbour', () => {
    expect(LINKS.filter(({ from, to }) => from.join(':') === to.join(':'))).toEqual([]);
  });

  it('REQ-BOARD-NBR-01 no neighbour is outside the grid', () => {
    expect(LINKS.filter(({ to }) => !isInGrid(to))).toEqual([]);
  });

  it('REQ-BOARD-NBR-01 adjacency is symmetric', () => {
    const reversed = LINKS.map(({ from, to }) => ({ from: to, to: from }));

    expect(linkKeys(reversed)).toEqual(linkKeys(LINKS));
  });
});

describe('REQ-BOARD-NBR-02 neighbours ignore the cell type', () => {
  it.each(['water', 'mountain'] as const)(
    'REQ-BOARD-NBR-02 a neighbour of type %s is still a neighbour',
    (cellType) => {
      const cells = [cellOf([2, 2]), cellOf([3, 2], cellType), cellOf([1, 2])];

      expect(neighboursIn(cells, [2, 2])).toEqual([
        [3, 2],
        [1, 2],
      ]);
    },
  );
});

describe('REQ-BOARD-NBR-03 neighbours are cells of the board', () => {
  it('REQ-BOARD-NBR-03 a cell next to a hole does not list the hole', () => {
    const cells = [cellOf([1, 2]), cellOf([2, 2]), cellOf([2, 1])];

    expect(neighboursIn(cells, [2, 2])).toEqual([
      [2, 1],
      [1, 2],
    ]);
  });

  it('REQ-BOARD-NBR-03 the only cell of a board has no neighbours', () => {
    expect(neighboursIn([cellOf([2, 2])], [2, 2])).toEqual([]);
  });
});
