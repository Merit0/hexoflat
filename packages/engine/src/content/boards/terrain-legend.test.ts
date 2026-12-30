import { describe, expect, it } from 'vitest';
import { lintSeam } from '../../board-setup/board-linter';
import { drawnBoard } from '../../board-setup/drawn-board-test-setup';
import { validateStaticBoardForSave } from '../../board-setup/validate-static-board-save';
import { formatBoardRow, parseBoardRows } from '../../boards/board-rows';
import type { ExitSide } from '../../boards/exits';
import { layoutOfDrawing } from '../../world/token-layout';
import { validateContent } from '../validate-content';
import { STATIC_DRAWINGS } from '.';
import {
  assertDrawingLegends,
  assertDrawingSchemas,
  legendLetterConflicts,
  legendLettersOutside,
} from './drawing-legend';
import { StaticBoardDrawingSchema, type LegendEntry, type StaticBoardDrawing } from './schemas';
import { SILESIA_BOARD } from './static/silesia';
import { SILESIA_EAST_BOARD } from './static/silesia-east';
import { SILESIA_NORTH_BOARD } from './static/silesia-north';
import { SILESIA_SOUTH_BOARD } from './static/silesia-south';
import { SILESIA_WEST_BOARD } from './static/silesia-west';

const STONE_AT = { columnIndex: 7, rowIndex: 4 };
const boulders = (instances: number): LegendEntry => ({ hexobjectKey: 'boulder', instances });

function withStone(
  drawing: StaticBoardDrawing,
  legend: Record<string, LegendEntry> = {},
): StaticBoardDrawing {
  const grid = parseBoardRows(drawing.rows);
  grid[STONE_AT.rowIndex][STONE_AT.columnIndex] = '&';
  return {
    ...drawing,
    legend: { ...drawing.legend, ...legend },
    rows: grid.map(formatBoardRow),
  };
}

const withMountains = (drawing: StaticBoardDrawing): StaticBoardDrawing => ({
  ...drawing,
  legend: { ...drawing.legend, '^': boulders(5) },
});
const accepts = (symbol: string) =>
  StaticBoardDrawingSchema.safeParse({
    ...SILESIA_BOARD,
    legend: { ...SILESIA_BOARD.legend, [symbol]: { hexobjectKey: 'boulder' } },
  }).success;
const tokensAtStone = (drawing: StaticBoardDrawing) =>
  layoutOfDrawing(drawing, drawing.id, 'DRAWN').filter(
    ({ at }) => at.columnIndex === STONE_AT.columnIndex && at.rowIndex === STONE_AT.rowIndex,
  );

describe('REQ-RT-086 a terrain symbol can be a legend key', () => {
  it.each(['&', '^', '=', '*', ':', '%', '+', 'S', '9'])(
    'REQ-RT-086 the legend takes %s',
    (symbol) => {
      expect(accepts(symbol)).toBe(true);
    },
  );

  it.each(['.', '#', '~', '>', '$', 'a', '&&', '&^', ''])(
    'REQ-RT-086 the legend refuses "%s"',
    (symbol) => {
      expect(accepts(symbol)).toBe(false);
    },
  );

  it.each(['.', '#', '~', '>'])('REQ-RT-086 content load and save refuse "%s"', (symbol) => {
    const drawing = withStone(SILESIA_BOARD, { [symbol]: boulders(1) });

    expect(() => assertDrawingSchemas([drawing])).toThrow(/DRAWING_INVALID|failed content schema/);
    expect(validateStaticBoardForSave(drawing)).toMatchObject({ ok: false });
  });

  it.each(['&', '^'])('REQ-RT-086 %s keeps the stack limit of the token', (symbol) => {
    expect(() =>
      assertDrawingSchemas([withStone(SILESIA_BOARD, { [symbol]: boulders(6) })]),
    ).toThrow(/6 instances of .*boulder.* exceed its stack of 5/);
  });

  it('REQ-RT-086 only the silesia boards have terrain symbols in their shipped legends', () => {
    const placed = STATIC_DRAWINGS.flatMap(({ id, legend }: StaticBoardDrawing) =>
      Object.entries(legend)
        .filter(([symbol]) => !/^[A-Z0-9]$/.test(symbol))
        .map(([symbol, entry]) => [id, symbol, entry]),
    );

    expect(placed).toEqual([
      ['silesia', '&', boulders(5)],
      ['silesia', '^', boulders(5)],
      ['silesia-north', '&', boulders(3)],
      ['silesia-north', '^', boulders(5)],
      ['silesia-west', '^', boulders(5)],
      ['silesia-east', '&', boulders(2)],
      ['silesia-east', '^', boulders(5)],
      ['silesia-south', '&', boulders(2)],
      ['silesia-south', '^', boulders(5)],
    ]);
  });
});

describe('REQ-RT-087 each board gives a terrain symbol its own placement', () => {
  const five = withStone(SILESIA_BOARD, { '&': boulders(5) });
  const three = withStone(SILESIA_EAST_BOARD, { '&': boulders(3) });
  const none = withStone(SILESIA_WEST_BOARD);
  const tree = withStone(SILESIA_NORTH_BOARD, { '&': { hexobjectKey: 'tree' } });
  const boards = [five, three, none, tree];

  it('REQ-RT-087 five, three, none and another token live side by side', () => {
    expect(() => assertDrawingLegends(boards)).not.toThrow();
    expect(boards.map((board) => tokensAtStone(board).length)).toEqual([5, 3, 0, 1]);
    expect(tokensAtStone(tree)[0].token.hexobjectKey).toBe('tree');
    for (const board of boards)
      expect(drawnBoard(board).map.tileAt(STONE_AT)?.cellType).toBe('stone');
  });

  it('REQ-RT-087 the editor of one board does not see the terrain entries of another', () => {
    const letters = legendLettersOutside(boards, SILESIA_SOUTH_BOARD.id);

    expect(letters.has('&')).toBe(false);
    expect(letters.get('A')).toBe('tree');
  });

  it('REQ-RT-087 a letter still means one token on all boards', () => {
    const other = { ...three, legend: { ...three.legend, A: { hexobjectKey: 'boulder' } } };

    expect(legendLetterConflicts([five, other])).toEqual([
      expect.stringContaining('letter "A" is "tree"'),
    ]);
  });
});

describe('REQ-RT-088 boulders on the mountains of the board edge', () => {
  const SEAMS: readonly [ExitSide, StaticBoardDrawing][] = [
    ['N', SILESIA_NORTH_BOARD],
    ['S', SILESIA_SOUTH_BOARD],
    ['W', SILESIA_WEST_BOARD],
    ['E', SILESIA_EAST_BOARD],
  ];

  it.each(SEAMS)('REQ-RT-088 the seam %s stays valid', (side, neighbour) => {
    expect(lintSeam(withMountains(SILESIA_BOARD), withMountains(neighbour), side)).toEqual([]);
    expect(lintSeam(withMountains(SILESIA_BOARD), neighbour, side)).toEqual([]);
  });

  it('REQ-RT-088 the cells and the connectors of each board stay the same', () => {
    for (const drawing of STATIC_DRAWINGS)
      expect(drawnBoard(withMountains(drawing)).map.cells, drawing.id).toEqual(
        drawnBoard(drawing).map.cells,
      );
  });

  it('REQ-RT-088 the content validation accepts the drawings', () => {
    const earth = new Set([SILESIA_BOARD.id, ...SEAMS.map(([, { id }]) => id)]);
    const drawings = STATIC_DRAWINGS.map((drawing) =>
      earth.has(drawing.id) ? withMountains(drawing) : drawing,
    );

    expect(() => validateContent(drawings)).not.toThrow();
    expect(validateStaticBoardForSave(withMountains(SILESIA_BOARD))).toMatchObject({ ok: true });
  });
});
