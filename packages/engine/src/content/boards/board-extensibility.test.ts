import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EDimension } from '../../dimensions/dimensions';
import { formatBoardRow, parseBoardRows } from '../../boards/board-rows';
import type * as Catalogue from './board-catalogue';
import type { StaticBoardDrawing } from './schemas';
import { SILESIA_NORTH_BOARD } from './static/silesia-north';

const CATALOGUE = './board-catalogue';
const FAR_NORTH = 'far-north';

const FAR_NORTH_BOARD: StaticBoardDrawing = {
  id: FAR_NORTH,
  dimension: EDimension.EARTH,
  background: '/hex-assets/board-hexes/grass-hex.png',
  legend: {
    A: { hexobjectKey: 'tree', overrides: { regrowMs: 25000 } },
  },
  rows: [
    '^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^ ^',
    ' ^ . . . . . . . . . . . . . . . . ^',
    '^ . . . . . . . . . . . . . . . . ^',
    ' ^ . . . . . . . . . . . . . . . . ^',
    '^ . . . . . . . . . . . . . . . . ^',
    ' ^ . . . . . . . . . . . . . . . . ^',
    '^ . . . . . . . . . . . . . . . . ^',
    ' ^ . . . . . . . . . . . . . . . . ^',
    '^ . . . . . . . . . . . . . . . . ^',
    ' ^ . . . . . . . . . . . . . . . . ^',
    '^ . . . . . . . . . . . . . . . . ^',
    ' ^ . . . . . . . . . . . . . . . . ^',
    '^ . . . . . . . . . . . . . . . . ^',
    ' ^ . . . . . . . . . . . . . . . . ^',
    '^ . . . . . . . . . A . . . . . . ^',
    ' ^ . . . . . . . . . . . . . . . . ^',
    '^ ^ ^ ^ ^ ^ ^ ^ ^ > ^ ^ ^ ^ ^ ^ ^ ^',
  ],
};

const NORTH_EXIT = { columnIndex: 9, rowIndex: 0 };
const NORTH_PASS = [1, 2, 3].map((rowIndex) => ({ columnIndex: 9, rowIndex }));

function withNorthExit(drawing: StaticBoardDrawing): StaticBoardDrawing {
  const grid = parseBoardRows(drawing.rows);
  for (const at of NORTH_PASS) grid[at.rowIndex][at.columnIndex] = '.';
  grid[NORTH_EXIT.rowIndex][NORTH_EXIT.columnIndex] = '>';
  return { ...drawing, rows: grid.map(formatBoardRow) };
}

type Rows = typeof Catalogue.BOARD_CATALOGUE;

function addFarNorth(rows: Rows, { surfaceBoard }: typeof Catalogue) {
  return {
    ...rows,
    'silesia-north': surfaceBoard('Silesia North', withNorthExit(SILESIA_NORTH_BOARD), {
      x: 0,
      y: -1,
    }),
    [FAR_NORTH]: surfaceBoard('Far North', FAR_NORTH_BOARD, { x: 0, y: -2 }),
  };
}

beforeEach(() => {
  vi.resetModules();
  vi.doMock(CATALOGUE, async (importOriginal) => {
    const original = await importOriginal<typeof Catalogue>();
    return { ...original, BOARD_CATALOGUE: addFarNorth(original.BOARD_CATALOGUE, original) };
  });
});

afterEach(() => vi.doUnmock(CATALOGUE));

describe('BOARD-DOMAIN:S6 a static board added by drawing, catalogue row and atlas row', () => {
  it('BOARD-DOMAIN:S6 is a valid EARTH surface board north of silesia-north', async () => {
    const { LOCATION_KEYS, LOCATION_DIMENSIONS, boardRoleOf } =
      await import('../../registry/location-key');
    const { MapRegistry } = await import('../../registry/world-map-registry');
    const { STATIC_DRAWINGS } = await import('./index');
    const { BOARD_ATLAS, atlasNeighbour } = await import('./atlas');
    const { validateBoardContent } = await import('./validate-board-content');
    const { lintSeam } = await import('../../board-setup/board-linter');

    expect(LOCATION_KEYS).toContain(FAR_NORTH);
    expect(LOCATION_DIMENSIONS[FAR_NORTH as never]).toBe(EDimension.EARTH);
    expect(boardRoleOf(FAR_NORTH)).toBe('surface');
    expect(MapRegistry.get(FAR_NORTH as never)).toMatchObject({
      boardKind: 'STATIC',
      willZone: 'paid',
      fogPolicy: 'FOG',
      staticDrawing: FAR_NORTH_BOARD,
    });
    expect(STATIC_DRAWINGS.map(({ id }) => id)).toContain(FAR_NORTH);
    expect(BOARD_ATLAS[FAR_NORTH as never]).toEqual({ x: 0, y: -2 });
    expect(atlasNeighbour('silesia-north', 'N')).toBe(FAR_NORTH);
    expect(atlasNeighbour(FAR_NORTH, 'S')).toBe('silesia-north');
    const north = STATIC_DRAWINGS.find(({ id }) => id === 'silesia-north')!;
    expect(lintSeam(north, FAR_NORTH_BOARD, 'N')).toEqual([]);
    expect(() => validateBoardContent()).not.toThrow();
  });
});
