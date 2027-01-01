import { describe, expect, it } from 'vitest';
import { findOrAllocateLegendLetter, listBoardObjects } from '../board-setup/static-board-editor';
import { serializeStaticBoardDrawing } from '../board-setup/static-board-serializer';
import { validateStaticBoardForSave } from '../board-setup/validate-static-board-save';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { STATIC_DRAWINGS } from './boards';
import { assertDrawingSchemas } from './boards/drawing-legend';
import {
  LegendEntrySchema,
  StaticBoardDrawingSchema,
  type LegendEntry,
  type StaticBoardDrawing,
} from './boards/schemas';
import { SILESIA_BOARD } from './boards/static/silesia';
import { CONTENT } from './content-map';
import { ContentDefinitionSchema } from './content-schema';

const BAD_COUNTS = [
  0,
  -1,
  1.5,
  Number.NaN,
  Number.POSITIVE_INFINITY,
  Number.MAX_SAFE_INTEGER + 1,
  '5',
];

const withBoulders = (entry: Partial<LegendEntry>): StaticBoardDrawing => ({
  ...SILESIA_BOARD,
  legend: { ...SILESIA_BOARD.legend, R: { hexobjectKey: 'boulder', ...entry } },
});
const accepts = (entry: unknown) => LegendEntrySchema.safeParse(entry).success;

describe('REQ-TF-066 REQ-TF-067 a token definition declares its stack', () => {
  const declared = (stack: unknown, key: 'boulder' | 'chest' | 'hero' = 'boulder') =>
    ContentDefinitionSchema.safeParse({ ...CONTENT[key], stack }).success;

  it('REQ-TF-066 only the boulder of the shipped content stacks, up to five', () => {
    const stacks = Object.entries(CONTENT).filter(([, { stack }]) => stack);

    expect(stacks.map(([key, { stack }]) => [key, stack])).toEqual([['boulder', { max: 5 }]]);
  });

  it('REQ-TF-066 a token holds no copy of the declaration', () => {
    expect(HexObjectFactory.create('play:t1', 'boulder')).not.toHaveProperty('stack');
  });

  it.each(BAD_COUNTS)('REQ-TF-067 the maximum %s is refused', (max) => {
    expect(declared({ max })).toBe(false);
  });

  it('REQ-TF-067 the declaration is strict and a hero has none', () => {
    expect(declared({ max: 5 })).toBe(true);
    expect(declared({ max: 5 }, 'chest')).toBe(true);
    expect(declared(undefined)).toBe(true);
    expect(declared({})).toBe(false);
    expect(declared({ max: 5, amount: 2 })).toBe(false);
    expect(declared({ max: 5 }, 'hero')).toBe(false);
  });
});

const SHIPPED_STACKS: Record<string, [string, number][]> = {
  silesia: [
    ['&', 5],
    ['^', 5],
  ],
  'silesia-north': [
    ['&', 3],
    ['^', 5],
  ],
  'silesia-south': [
    ['&', 2],
    ['^', 5],
  ],
  'silesia-west': [['^', 5]],
  'silesia-east': [
    ['&', 2],
    ['^', 5],
  ],
};

describe('REQ-TF-067 a drawing declares the instances of a cell', () => {
  it.each(BAD_COUNTS)('REQ-TF-067 %s instances are refused', (instances) => {
    expect(accepts({ hexobjectKey: 'boulder', instances })).toBe(false);
  });

  it('REQ-TF-067 the count stays within the stack of the token', () => {
    expect([1, 5, 6].map((instances) => accepts({ hexobjectKey: 'boulder', instances }))).toEqual([
      true,
      true,
      false,
    ]);
    expect([1, 2].map((instances) => accepts({ hexobjectKey: 'tree', instances }))).toEqual([
      true,
      false,
    ]);
  });

  it('REQ-TF-067 the replacement must hold the same count', () => {
    expect(accepts({ hexobjectKey: 'boulder', replacement: 'tree', instances: 2 })).toBe(false);
    expect(
      accepts({ hexobjectKey: 'camping-entrance', replacement: 'boulder', instances: 2 }),
    ).toBe(false);
    expect(accepts({ hexobjectKey: 'camping-entrance', replacement: 'boulder' })).toBe(true);
  });

  it('REQ-TF-067 the content load names the drawing with a sixth boulder', () => {
    expect(() => assertDrawingSchemas([withBoulders({ instances: 5 })])).not.toThrow();
    expect(() => assertDrawingSchemas([withBoulders({ instances: 6 })])).toThrow(
      /silesia[^]*6 instances of .*boulder.* exceed its stack of 5/,
    );
    expect(validateStaticBoardForSave(withBoulders({ instances: 6 }))).toMatchObject({ ok: false });
  });

  it.each(STATIC_DRAWINGS)(
    'REQ-TF-067 the shipped drawing $id has only known stacks',
    (drawing) => {
      const { id, legend } = StaticBoardDrawingSchema.parse(drawing);
      const stacks = Object.entries(legend).filter(([, { instances }]) => instances !== undefined);

      expect(stacks.map(([symbol, { instances }]) => [symbol, instances])).toEqual(
        SHIPPED_STACKS[id] ?? [],
      );
    },
  );
});

describe('REQ-TF-067 the board editor keeps the instances', () => {
  it('REQ-TF-067 a stack and a single boulder have different letters', () => {
    const legend = { S: { hexobjectKey: 'boulder', instances: 5 } };

    expect(findOrAllocateLegendLetter(legend, { hexobjectKey: 'boulder' })).not.toBe('S');
    expect(findOrAllocateLegendLetter(legend, { hexobjectKey: 'boulder', instances: 5 })).toBe('S');
    expect(
      findOrAllocateLegendLetter(
        { R: { hexobjectKey: 'boulder' } },
        {
          hexobjectKey: 'boulder',
          instances: 1,
        },
      ),
    ).toBe('R');
  });

  it('REQ-TF-067 the written file and the object list name every instance', () => {
    const drawing = withBoulders({ instances: 5 });
    const boulders = listBoardObjects(drawing).find(
      ({ hexobjectKey }) => hexobjectKey === 'boulder',
    )!;

    expect(serializeStaticBoardDrawing(drawing)).toContain(
      "R: { hexobjectKey: 'boulder', instances: 5 }",
    );
    expect(boulders.count).toBe(boulders.cellKeys.length * 5);
  });
});
