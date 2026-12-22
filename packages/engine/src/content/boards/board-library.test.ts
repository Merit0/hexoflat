import { EDimension } from '../../dimensions/dimensions';
import { describe, expect, it } from 'vitest';
import { STATIC_DRAWINGS } from './index';
import { validateBoardContent } from './validate-board-content';
import { lintStaticDrawing } from '../../board-setup/board-linter';
import { BOARD_ATLAS, BoardAtlasSchema, atlasExitProblems } from './atlas';
import { BOARD_COLUMNS, BOARD_ROWS } from '../../boards/board-size';
import { StaticBoardDrawingSchema } from './schemas';
import { RecipeSchema } from './recipe-schema';
import { CAVE_MODEL } from './models/cave';
import { CONTENT_VERSION } from '../content-version';

describe('board content library', () => {
  it('is checked against content version 3', () => {
    expect(CONTENT_VERSION).toBe(3);
  });

  it('passes Zod schema validation', () => {
    expect(() => validateBoardContent()).not.toThrow();
  });

  it.each(STATIC_DRAWINGS)('static drawing "$id" passes the library linter', (drawing) => {
    expect(lintStaticDrawing(drawing, BOARD_COLUMNS, BOARD_ROWS)).toEqual([]);
  });

  it.each(STATIC_DRAWINGS)(
    'static drawing "$id" has an exit exactly on the sides where the atlas has a neighbour (REQ-BOARD-009)',
    (drawing) => {
      expect(atlasExitProblems([drawing])).toEqual([]);
    },
  );

  it('REQ-BOARD-009 flags a missing and a surplus exit', () => {
    const north = STATIC_DRAWINGS.find((drawing) => drawing.id === 'silesia-north')!;
    const withEast = { ...BOARD_ATLAS, 'silesia-east': { x: 1, y: -1 } };
    const [missing, ...moreMissing] = atlasExitProblems([north], withEast);
    expect(moreMissing).toEqual([]);
    expect(missing.code).toBe('ATLAS_EXIT_MISSING');
    expect(missing.message).toMatch(/neighbour on E/);
    const unresolved = atlasExitProblems([north], {});
    expect(unresolved.map(({ code }) => code)).toEqual(['ATLAS_EXIT_UNRESOLVED']);
    expect(unresolved[0].message).toMatch(/exit on S has no atlas neighbour/);
  });

  it('the atlas schema rejects unknown board ids and two boards on one position', () => {
    expect(BoardAtlasSchema.safeParse(BOARD_ATLAS).success).toBe(true);
    expect(BoardAtlasSchema.safeParse({ atlantis: { x: 5, y: 5 } }).success).toBe(false);
    const clash = BoardAtlasSchema.safeParse({ silesia: { x: 0, y: 0 }, cave: { x: 0, y: 0 } });
    expect(clash.success).toBe(false);
    expect(clash.error?.message).toMatch(/share position 0:0/);
    expect(BoardAtlasSchema.safeParse({ silesia: { x: 0.5, y: 0 } }).success).toBe(false);
  });

  it('every atlas board is a known static drawing', () => {
    const ids = new Set(STATIC_DRAWINGS.map((drawing) => drawing.id));
    for (const id of Object.keys(BOARD_ATLAS)) expect(ids.has(id), id).toBe(true);
  });

  describe('REQ-BOARD-001: frame is at most BOARD_COLUMNS x BOARD_ROWS', () => {
    const cells = (count: number) => Array.from({ length: count }, () => '.').join(' ');
    const drawing = (rows: string[]) => ({
      id: 'x',
      dimension: EDimension.EARTH,
      background: '',
      legend: {},
      rows,
    });

    it('accepts a full-frame drawing', () => {
      const rows = Array.from({ length: BOARD_ROWS }, () => cells(BOARD_COLUMNS));
      expect(StaticBoardDrawingSchema.safeParse(drawing(rows)).success).toBe(true);
    });

    it('rejects too many rows', () => {
      const rows = Array.from({ length: BOARD_ROWS + 1 }, () => cells(3));
      expect(StaticBoardDrawingSchema.safeParse(drawing(rows)).success).toBe(false);
    });

    it('rejects too many cells in a row', () => {
      const rows = [cells(BOARD_COLUMNS + 1)];
      expect(StaticBoardDrawingSchema.safeParse(drawing(rows)).success).toBe(false);
    });

    it('rejects a recipe frame larger than the board', () => {
      expect(
        RecipeSchema.safeParse({ ...CAVE_MODEL, frame: { columns: BOARD_COLUMNS + 1, rows: 3 } })
          .success,
      ).toBe(false);
      expect(
        RecipeSchema.safeParse({ ...CAVE_MODEL, frame: { columns: 3, rows: BOARD_ROWS + 1 } })
          .success,
      ).toBe(false);
    });
  });
});
