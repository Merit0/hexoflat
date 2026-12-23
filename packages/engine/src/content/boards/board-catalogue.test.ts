import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EDimension } from '../../dimensions/dimensions';
import { formatBoardRow } from '../../boards/board-rows';
import { BOARD_COLUMNS, BOARD_ROWS } from '../../boards/board-size';
import type { StaticBoardDrawing } from './schemas';
import { CAMPING_BOARD } from './static/camping';
import { SILESIA_EAST_BOARD } from './static/silesia-east';
import type * as Catalogue from './board-catalogue';
import type { LocationKey } from '../../registry/location-key';
import { NO_GEAR } from '../../world/hero-sight-test-setup';

const CATALOGUE = './board-catalogue';
const FAR_EAST = 'far-east';

const EAST_EXIT_ROWS = [7, 8, 9];

function farEastRow(rowIndex: number): string {
  const closed = rowIndex === 0 || rowIndex === BOARD_ROWS - 1;
  const cells = Array.from({ length: BOARD_COLUMNS }, (_, columnIndex) => {
    if (columnIndex === 0 && EAST_EXIT_ROWS.includes(rowIndex)) return '>';
    return closed || columnIndex === 0 || columnIndex === BOARD_COLUMNS - 1 ? '^' : '.';
  });
  return formatBoardRow(cells, rowIndex);
}

const FAR_EAST_BOARD: StaticBoardDrawing = {
  id: FAR_EAST,
  dimension: EDimension.EARTH,
  background: '/hex-assets/board-hexes/grass-hex.png',
  legend: {},
  rows: Array.from({ length: BOARD_ROWS }, (_, rowIndex) => farEastRow(rowIndex)),
};

function withEastExit(drawing: StaticBoardDrawing): StaticBoardDrawing {
  const rows = drawing.rows.map((row, index) =>
    EAST_EXIT_ROWS.includes(index) ? row.replace(/K \^$/, '. >') : row,
  );
  return { ...drawing, rows };
}

function withCornerExit(drawing: StaticBoardDrawing): StaticBoardDrawing {
  return { ...drawing, rows: [drawing.rows[0].replace(/^\^/, '>'), ...drawing.rows.slice(1)] };
}

type Rows = typeof Catalogue.BOARD_CATALOGUE;
type Edit = (rows: Rows, original: typeof Catalogue) => Record<string, Catalogue.BoardCatalogueRow>;

function mockCatalogue(edit: Edit) {
  vi.doMock(CATALOGUE, async (importOriginal) => {
    const original = await importOriginal<typeof Catalogue>();
    return { ...original, BOARD_CATALOGUE: edit(original.BOARD_CATALOGUE, original) };
  });
}

const eastWithExit = ({ surfaceBoard }: typeof Catalogue) =>
  surfaceBoard('Silesia East', withEastExit(SILESIA_EAST_BOARD), { x: 1, y: 0 });

const farEast = ({ surfaceBoard }: typeof Catalogue, drawing = FAR_EAST_BOARD) =>
  surfaceBoard('Far East', drawing, { x: 2, y: 0 });

beforeEach(() => vi.resetModules());
afterEach(() => vi.doUnmock(CATALOGUE));

describe('board catalogue: a new world board', () => {
  beforeEach(() =>
    mockCatalogue((rows, original) => ({
      ...rows,
      'silesia-east': eastWithExit(original),
      [FAR_EAST]: farEast(original),
    })),
  );

  it('is derived into every board list from its drawing and atlas row', async () => {
    const { LOCATION_KEYS, LOCATION_DIMENSIONS, boardRoleOf } =
      await import('../../registry/location-key');
    const { MapRegistry } = await import('../../registry/world-map-registry');
    const { STATIC_DRAWINGS } = await import('./index');
    const { BOARD_ATLAS } = await import('./atlas');
    const { validateBoardContent } = await import('./validate-board-content');

    expect(LOCATION_KEYS).toContain(FAR_EAST);
    expect(LOCATION_DIMENSIONS[FAR_EAST as never]).toBe(EDimension.EARTH);
    expect(boardRoleOf(FAR_EAST)).toBe('surface');
    expect(MapRegistry.get(FAR_EAST as never)).toMatchObject({
      boardKind: 'STATIC',
      willZone: 'paid',
      fogPolicy: 'FOG',
      staticDrawing: FAR_EAST_BOARD,
    });
    expect(STATIC_DRAWINGS.map(({ id }) => id)).toContain(FAR_EAST);
    expect(BOARD_ATLAS[FAR_EAST as never]).toEqual({ x: 2, y: 0 });
    expect(() => validateBoardContent()).not.toThrow();
  });

  it('is reached by travel across the east edge and left the same way', async () => {
    const { createServerWorld } = await import('../../world/hero-presence-test-setup');
    const { travelWorld } = await import('../../world/travel');
    const { emptyProgressState } = await import('../../aggregates/progress-state');
    const { emptyInventoryState } = await import('../../inventory/inventory-state');
    const { testGame } = await import('../../world/game-boards-test-setup');
    const { heroCellOf } = await import('../../world/hero-presence');
    const { teleportHero } = await import('../../world/hero-presence-test-setup');
    const run = (world: ReturnType<typeof createServerWorld>) => ({
      world,
      progress: emptyProgressState('hero'),
      inventory: emptyInventoryState('hero'),
      heroId: 'hero',
      now: 1_000,
      loadStored: () => null,
      loadById: () => null,
      create: (key: LocationKey) =>
        createServerWorld(key, `fresh-${key}`, 'seed', 'hero', NO_GEAR, testGame()),
      game: testGame(),
    });

    const east = createServerWorld('silesia-east', 'east-1', 'seed', 'hero', NO_GEAR, testGame());
    teleportHero(east, { columnIndex: 17, rowIndex: 8 });
    const there = travelWorld(run(east), { kind: 'exit' });
    if (!there.ok) throw new Error(there.code);
    expect(there.destination.locationKey).toBe(FAR_EAST);
    expect(heroCellOf(there.destination)).toEqual({ columnIndex: 1, rowIndex: 8 });

    teleportHero(there.destination, { columnIndex: 0, rowIndex: 8 });
    const back = travelWorld(run(there.destination), { kind: 'exit' });
    if (!back.ok) throw new Error(back.code);
    expect(back.destination.locationKey).toBe('silesia-east');
  });
});

describe('board catalogue: broken atlas fixtures fail at load', () => {
  it.each([
    [
      'ATLAS_EXIT_UNRESOLVED',
      "a '>' with no atlas neighbour",
      (rows: Rows, original: typeof Catalogue) => ({
        ...rows,
        'silesia-east': eastWithExit(original),
      }),
    ],
    [
      'ATLAS_EXIT_MISSING',
      "an atlas neighbour with no '>'",
      (rows: Rows, original: typeof Catalogue) => ({ ...rows, [FAR_EAST]: farEast(original) }),
    ],
    [
      'ATLAS_EXIT_AMBIGUOUS',
      "a '>' in a corner, as near to two sides",
      (rows: Rows, original: typeof Catalogue) => ({
        ...rows,
        'silesia-east': eastWithExit(original),
        [FAR_EAST]: farEast(original, withCornerExit(FAR_EAST_BOARD)),
      }),
    ],
  ])('%s: %s', async (code, _case, edit) => {
    mockCatalogue(edit);
    await expect(import('../../world/travel')).rejects.toMatchObject({
      name: 'BoardCatalogueError',
      code,
    });
  });
});

describe('board catalogue: broken catalogue fixtures fail at load', () => {
  it('BOARD_ID_MISMATCH: a row whose recipe has another id', async () => {
    mockCatalogue((rows) => ({ ...rows, 'second-camp': { ...rows.camping } }));
    await expect(import('../../registry/location-key')).rejects.toMatchObject({
      name: 'BoardCatalogueError',
      code: 'BOARD_ID_MISMATCH',
    });
  });

  it('BOARD_ROLE_NOT_UNIQUE: a second camp under its own id', async () => {
    mockCatalogue((rows) => ({
      ...rows,
      'second-camp': {
        ...rows.camping,
        drawing: { ...CAMPING_BOARD, id: 'second-camp' },
        recipe: { ...rows.camping.recipe, id: 'second-camp' },
      },
    }));
    await expect(import('../../registry/location-key')).rejects.toMatchObject({
      name: 'BoardCatalogueError',
      code: 'BOARD_ROLE_NOT_UNIQUE',
    });
  });

  it('UNKNOWN_BOARD: the registry refuses a board outside the catalogue', async () => {
    const { MapRegistry } = await import('../../registry/world-map-registry');
    expect(() => MapRegistry.get('atlantis' as never)).toThrow(
      expect.objectContaining({ name: 'BoardCatalogueError', code: 'UNKNOWN_BOARD' }),
    );
  });
});

describe('board catalogue: broken drawing legends fail at load', () => {
  it('DRAWING_INVALID: an overrides key the legend schema does not declare', async () => {
    mockCatalogue((rows, original) => ({
      ...rows,
      'silesia-east': original.surfaceBoard(
        'Silesia East',
        {
          ...SILESIA_EAST_BOARD,
          legend: {
            ...SILESIA_EAST_BOARD.legend,
            A: { hexobjectKey: 'tree', overrides: { regrowMs: 25000, growFast: true } },
          },
        } as StaticBoardDrawing,
        { x: 1, y: 0 },
      ),
    }));
    const loading = import('../../world/travel');
    await expect(loading).rejects.toMatchObject({
      name: 'BoardCatalogueError',
      code: 'DRAWING_INVALID',
    });
    await expect(loading).rejects.toThrow('growFast');
  });

  it('LEGEND_LETTER_CONFLICT: one letter means another token on another board', async () => {
    mockCatalogue((rows, original) => ({
      ...rows,
      'silesia-east': original.surfaceBoard(
        'Silesia East',
        {
          ...SILESIA_EAST_BOARD,
          legend: { ...SILESIA_EAST_BOARD.legend, F: { hexobjectKey: 'rock' } },
        },
        { x: 1, y: 0 },
      ),
    }));
    const loading = import('../../world/travel');
    await expect(loading).rejects.toMatchObject({
      name: 'BoardCatalogueError',
      code: 'LEGEND_LETTER_CONFLICT',
    });
    await expect(loading).rejects.toThrow('letter "F"');
  });

  it('every legend letter means one token key across all drawings', async () => {
    const { STATIC_DRAWINGS } = await import('./index');
    const keysByLetter = new Map<string, Set<string>>();
    for (const drawing of STATIC_DRAWINGS) {
      for (const [letter, entry] of Object.entries(drawing.legend)) {
        keysByLetter.set(letter, (keysByLetter.get(letter) ?? new Set()).add(entry.hexobjectKey));
      }
    }
    for (const keys of keysByLetter.values()) expect(keys.size).toBe(1);
    expect(CAMPING_BOARD.legend.P).toEqual({ hexobjectKey: 'training-grounds' });
  });
});
