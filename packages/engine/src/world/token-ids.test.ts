import { describe, expect, it } from 'vitest';
import { STATIC_DRAWINGS } from '../content/boards';
import { StaticBoardDrawingSchema } from '../content/boards/schemas';
import { parseBoardRows } from '../boards/board-rows';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { parseCoordinateKey } from '../utils/hex-utils';
import { croupierOf } from './game-boards';
import { testBoard, testGame } from './game-boards-test-setup';
import { DrawnTokenIdError, drawnTokenId, drawnTokenIds, isDrawnTokenIdOf } from './token-ids';
import { layoutOfDrawing, type AuthoredDrawing } from './token-layout';
import { TokenRegistry } from './token-registry';

const AT = parseCoordinateKey('5:5');
const FIVE = ['silesia:5:5', 'silesia:5:5#1', 'silesia:5:5#2', 'silesia:5:5#3', 'silesia:5:5#4'];

const idsOf = (drawing: AuthoredDrawing, board = 'wood') =>
  layoutOfDrawing(drawing, board, 'DRAWN').map(({ token }) => token.id);

const stackOf = (instances: number | undefined, hexobjectKey = 'rock', rows = ['. S']) => ({
  rows,
  legend: { S: { hexobjectKey, instances }, T: { hexobjectKey: 'tree' } },
});

describe('identity: one drawn cell gives many stable ids', () => {
  it('REQ-TF-055 REQ-TF-056 slot 0 is the id of a single token and five slots differ', () => {
    expect(drawnTokenId('silesia', AT)).toBe('silesia:5:5');
    expect(drawnTokenIds('silesia', AT)).toEqual(['silesia:5:5']);
    expect(drawnTokenIds('silesia', AT, 5)).toEqual(FIVE);
  });

  it('REQ-TF-058 the same cell gives the same ids each time', () => {
    drawnTokenIds('silesia', parseCoordinateKey('1:1'), 3);

    expect(drawnTokenIds('silesia', AT, 5)).toEqual(FIVE);
  });

  it.each([1, 3, 7])('REQ-TF-059 five and %i instances share the lower slots', (count) => {
    const shared = Math.min(count, 5);

    expect(drawnTokenIds('silesia', AT, count).slice(0, shared)).toEqual(FIVE.slice(0, shared));
  });

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])(
    'REQ-TF-060 %d instances are refused',
    (count) => {
      expect(() => drawnTokenIds('silesia', AT, count)).toThrow(DrawnTokenIdError);
    },
  );

  it.each([-1, 1.5, Number.NaN, 1e21])('REQ-TF-060 the slot %d is refused', (slot) => {
    expect(() => drawnTokenId('silesia', AT, slot)).toThrow(DrawnTokenIdError);
  });

  it('REQ-TF-060 a cell that no drawing can have gives no id', () => {
    const outside = { columnIndex: -1, rowIndex: 0 };

    expect(() => drawnTokenId('silesia', outside)).toThrow(DrawnTokenIdError);
  });

  it.each([
    'silesia:5:5#0',
    'silesia:5:5#01',
    'silesia:5:5#',
    'silesia:5:5#-1',
    'silesia:5:5#1#2',
    'silesia:5:5#a',
    'silesia:5:5#1 ',
    'silesia:5:5#1\n',
    'silesia:5:5:1',
    'silesia:5#1',
    'silesia:05:5',
    'silesia#1',
    'play:t1',
    'camp:5:5',
    'camp:5:5#1',
  ])('REQ-TF-060 %j is no drawn id of silesia', (id) => {
    expect(isDrawnTokenIdOf('silesia', id)).toBe(false);
  });

  it('REQ-TF-060 the ids of two boards never meet, even when one name extends the other', () => {
    const boards = ['a', 'a:5', 'a:5:5'];
    const ids = boards.flatMap((board) =>
      [AT, parseCoordinateKey('5:1')].flatMap((at) => drawnTokenIds(board, at, 7)),
    );

    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids)
      expect(boards.filter((board) => isDrawnTokenIdOf(board, id))).toHaveLength(1);
  });

  it('REQ-TF-060 a played token never has the id of a drawn token', () => {
    const map = testBoard({ id: 'play', width: 7, height: 7 });
    const placed = croupierOf(map).placeNewToken(map, AT, (id) =>
      HexObjectFactory.create(id, 'rock'),
    );
    if (placed.kind === 'REFUSED') throw new Error('REFUSED');

    expect(placed.token.id).toBe('play:t1');
    expect(isDrawnTokenIdOf('play', placed.token.id)).toBe(false);
  });

  it('REQ-TF-060 the croupier refuses a second token with the id of a slot', () => {
    const map = testBoard({ width: 7, height: 7 }, testGame());
    const id = drawnTokenId(map.id, AT, 1);
    const place = (cell: string) =>
      croupierOf(map).placeToken(
        map,
        parseCoordinateKey(cell),
        HexObjectFactory.create(id, 'rock'),
      );

    expect(place('5:5')).toEqual({ kind: 'PLACED' });
    expect(place('6:6')).toEqual({ kind: 'REFUSED', code: 'TOKEN_ID_TAKEN' });
    expect(TokenRegistry.required(map).idsOn(map)).toEqual([id]);
  });
});

describe('layout: a drawing names the instances of a cell', () => {
  it.each(STATIC_DRAWINGS)('REQ-TF-056 every token of $id keeps the id of its cell', (drawing) => {
    const cells = parseBoardRows(drawing.rows).flatMap((symbols, row) =>
      symbols.flatMap((symbol, column) => {
        const entry = drawing.legend[symbol];
        return entry && entry.hexobjectKey !== 'hero' ? [`wood:${column}:${row}`] : [];
      }),
    );

    expect(idsOf(drawing)).toEqual(cells);
  });

  it.each(['rock', 'camping-entrance'])(
    'REQ-TF-055 REQ-TF-063 five %s tokens of one cell are separate instances',
    (kind) => {
      const layout = layoutOfDrawing(stackOf(5, kind), 'wood', 'DRAWN');

      expect(layout.map(({ token }) => token.id)).toEqual([
        'wood:1:0',
        'wood:1:0#1',
        'wood:1:0#2',
        'wood:1:0#3',
        'wood:1:0#4',
      ]);
      expect(layout.every(({ at }) => at.columnIndex === 1 && at.rowIndex === 0)).toBe(true);
      expect(new Set(layout.map(({ token }) => token)).size).toBe(5);
      expect(layout.map(({ token }) => token.hexobjectKey)).toEqual(Array(5).fill(kind));
    },
  );

  it('REQ-TF-058 a repeated layout is equal', () => {
    const [first, second] = [1, 2].map(() => layoutOfDrawing(stackOf(5), 'wood', 'DRAWN'));

    expect(second).toEqual(first);
  });

  it('REQ-TF-058 equal stacks on other cells and other boards share no id', () => {
    const drawing = stackOf(5, 'rock', ['S S', 'S']);
    const ids = [...idsOf(drawing), ...idsOf(drawing, 'camp')];

    expect(new Set(ids).size).toBe(30);
  });

  it('REQ-TF-059 tokens drawn elsewhere change no id of the stack', () => {
    const before = idsOf(stackOf(5));

    const after = idsOf(stackOf(5, 'rock', ['T S T', 'T T']));

    expect(after.filter((id) => id.startsWith('wood:1:0'))).toEqual(before);
  });

  it('REQ-TF-064 each instance of a replaced entry keeps its own id', () => {
    const entry = { hexobjectKey: 'camping-entrance', replacement: 'tree', instances: 2 };
    const layout = layoutOfDrawing({ rows: ['S'], legend: { S: entry } }, 'wood', 'REPLACEMENT');

    expect(layout).toMatchObject([
      { replaces: 'camping-entrance', token: { id: 'wood:0:0', hexobjectKey: 'tree' } },
      { replaces: 'camping-entrance', token: { id: 'wood:0:0#1', hexobjectKey: 'tree' } },
    ]);
  });

  it('REQ-TF-065 the content schema still refuses instances in a real drawing', () => {
    const [real] = STATIC_DRAWINGS;
    const [[symbol, entry]] = Object.entries(real.legend);
    const stacked = { ...real, legend: { ...real.legend, [symbol]: { ...entry, instances: 5 } } };

    expect(StaticBoardDrawingSchema.safeParse(real).success).toBe(true);
    expect(StaticBoardDrawingSchema.safeParse(stacked).success).toBe(false);
  });
});
