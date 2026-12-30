import { runInThisContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import type { StaticBoardDrawing } from '../content/boards/schemas';
import { EDimension } from '../dimensions/dimensions';
import {
  findOrAllocateLegendLetter,
  listBoardObjects,
  placeGroundAt,
  placeHexobjectAt,
  placeMountainAt,
  removeAllOfKind,
} from './static-board-editor';
import { serializeStaticBoardDrawing } from './static-board-serializer';

const CAVE = { hexobjectKey: 'cave-entrance', overrides: { delveProfileId: 'x' } };
const GATE = { hexobjectKey: 'homeland-gate', replacement: 'tree' };
const FIVE = { hexobjectKey: 'boulder', instances: 5 };
const DRAWING: StaticBoardDrawing = {
  id: 'terrain-legend',
  dimension: EDimension.EARTH,
  background: '/grass.png',
  legend: { '&': FIVE, '*': CAVE, '^': FIVE, A: { hexobjectKey: 'tree' }, G: GATE },
  rows: ['^ & A .', ' . & G *', '~ # > ='],
};

function readBack(text: string): StaticBoardDrawing {
  const literal = text.slice(text.indexOf('= {') + 2, text.lastIndexOf(' satisfies'));
  const source = literal.replace(/EDimension\.EARTH/, `'${EDimension.EARTH}'`);
  return runInThisContext(`(${source})`) as StaticBoardDrawing;
}

const written = (drawing: StaticBoardDrawing) => readBack(serializeStaticBoardDrawing(drawing));

describe('REQ-RT-089 the board editor keeps the terrain entries', () => {
  it('REQ-RT-089 the written file gives the same drawing back', () => {
    expect(written(DRAWING)).toEqual(DRAWING);
    expect(serializeStaticBoardDrawing(written(DRAWING))).toBe(
      serializeStaticBoardDrawing(DRAWING),
    );
  });

  it('REQ-RT-089 the file quotes a terrain symbol and leaves a letter bare', () => {
    const text = serializeStaticBoardDrawing(DRAWING);

    expect(text).toContain("    '&': { hexobjectKey: 'boulder', instances: 5 },");
    expect(text).toContain("    '^': { hexobjectKey: 'boulder', instances: 5 },");
    expect(text).toContain("    A: { hexobjectKey: 'tree' },");
  });

  it('REQ-RT-089 a drawing without terrain entries writes only the symbols', () => {
    const plain = { ...DRAWING, legend: { A: DRAWING.legend.A, G: GATE } };

    expect(written(plain)).toEqual(plain);
  });

  it('REQ-RT-089 an edit of another cell keeps the terrain entries', () => {
    const edited = placeMountainAt(DRAWING, { columnIndex: 3, rowIndex: 0 });

    expect(edited).toMatchObject({
      legend: DRAWING.legend,
      rows: ['^ & A ^', ...DRAWING.rows.slice(1)],
    });
    expect(placeGroundAt(DRAWING, { columnIndex: 1, rowIndex: 0 }).legend).toEqual(DRAWING.legend);
  });

  it('REQ-RT-089 a token placed on the ground takes a letter, never a terrain symbol', () => {
    const legend = { '&': { hexobjectKey: 'boulder' } };
    const drawing = { ...DRAWING, legend, rows: ['& .'] };

    expect(findOrAllocateLegendLetter(legend, legend['&'])).toBe('A');
    expect(placeHexobjectAt(drawing, { columnIndex: 1, rowIndex: 0 }, 'boulder')).toMatchObject({
      legend: { ...legend, A: { hexobjectKey: 'boulder' } },
      rows: ['& A'],
    });
  });

  it('REQ-RT-089 the object list counts the tokens on terrain', () => {
    expect(
      listBoardObjects(DRAWING).find(({ hexobjectKey }) => hexobjectKey === 'boulder'),
    ).toEqual({ hexobjectKey: 'boulder', count: 15, cellKeys: ['0:0', '1:0', '1:1'] });
  });

  it('REQ-RT-089 the removal of a kind drops its entries and keeps the terrain', () => {
    const mixed = {
      ...DRAWING,
      legend: { ...DRAWING.legend, R: { hexobjectKey: 'boulder' } },
      rows: ['^ & A R', ...DRAWING.rows.slice(1)],
    };

    const cleaned = removeAllOfKind(mixed, 'boulder');

    expect(cleaned.rows).toEqual(DRAWING.rows);
    expect(Object.keys(cleaned.legend).sort()).toEqual(['*', 'A', 'G']);
  });
});
