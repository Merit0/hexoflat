import { EDimension } from '../dimensions/dimensions';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CAMPING_BOARD } from '../content/boards/static/camping';
import { SILESIA_BOARD } from '../content/boards/static/silesia';
import { serializeStaticBoardDrawing } from './static-board-serializer';

const SILESIA_FILE = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../content/boards/static/silesia.ts',
);

describe('static board serializer', () => {
  it('writes the arrival marker of a drawing', () => {
    const text = serializeStaticBoardDrawing({
      ...SILESIA_BOARD,
      arrival: { columnIndex: 4, rowIndex: 6 },
    });
    expect(text).toMatch(/arrival:\s*\{\s*columnIndex:\s*4,\s*rowIndex:\s*6\s*\}/);
  });

  it('sorts the legend and drops letters no longer used by any cell', () => {
    const drawing = {
      id: 'test',
      dimension: EDimension.EARTH,
      background: '',
      legend: {
        Z: { hexobjectKey: 'boulder' as const },
        A: { hexobjectKey: 'tree' as const },
        Q: { hexobjectKey: 'chest' as const },
      },
      rows: ['. A', ' Z .'],
    };

    const text = serializeStaticBoardDrawing(drawing);

    expect(text.indexOf('A:')).toBeLessThan(text.indexOf('Z:'));
    expect(text).not.toContain('Q:');
  });

  it('serializes overrides on one line, matching the plan doc example', () => {
    const text = serializeStaticBoardDrawing(SILESIA_BOARD);
    expect(text).toContain("overrides: { delveProfileId: 'silesia-cave-north' }");
  });

  it('REQ-GATE-046 writes the replacement of a place beside its token key', () => {
    const text = serializeStaticBoardDrawing(CAMPING_BOARD);
    expect(text).toContain("G: { hexobjectKey: 'homeland-gate', replacement: 'tree' },");
  });

  it('is byte-identical to the committed silesia.ts — an editor Save with no real change must produce no git diff', () => {
    const onDisk = readFileSync(SILESIA_FILE, 'utf8');
    expect(serializeStaticBoardDrawing(SILESIA_BOARD)).toBe(onDisk);
  });
});
