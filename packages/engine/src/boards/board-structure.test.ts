import { describe, expect, it } from 'vitest';
import { assertCatalogueConnectors } from '../content/boards/board-connectors';
import { STATIC_DRAWINGS } from '../content/boards';
import { NO_GEAR } from '../map/hero-fog-test-setup';
import HexMapModel, { type BoardSpec } from '../map/models/hex-map-model';
import { HexTileModel, type CellGeometry } from '../map/models/hex-tile-model';
import { testGame } from '../world/game-boards-test-setup';
import { createServerWorld } from '../world/hero-presence-test-setup';
import { openBoard } from '../world/open-board';
import { SaveDocumentInvalidError } from '../world/save-document-error';
import { deserializeWorldDocument, serializeWorldDocument } from '../world/static-board-document';
import { buildStaticBoard } from '../board-setup/build-static-board';
import { boardDocumentOf, type BoardDocument } from './board-document';
import { assertConnectorTargets, type BoardInvalidCode } from './board-structure';
import { cellKeySchema } from './cell-key';

const ORIGIN = { columnIndex: 0, rowIndex: 0 };
const EAST = { columnIndex: 17, rowIndex: 8 };
const FRAME = { width: 18, height: 17 };

function boardWith(cells: CellGeometry[], spec: Partial<BoardSpec> = {}): HexMapModel {
  return new HexMapModel({
    id: 'board-1',
    mapId: 'silesia',
    ...FRAME,
    ...spec,
    cells: cells.map((cell) => new HexTileModel(cell)),
  });
}

const invalid = (code: BoardInvalidCode) =>
  expect.objectContaining({ name: 'BoardInvalidError', code }) as Error;

function caveDocument(change: (board: BoardDocument) => void) {
  const world = createServerWorld('cave', 'cave-1', 'b4-seed', 'hero', NO_GEAR, testGame());
  const document = JSON.parse(JSON.stringify(serializeWorldDocument(world))) as {
    board: BoardDocument;
  };
  change(document.board);
  return document;
}

const loadDocument = (document: unknown) => () =>
  deserializeWorldDocument(document, { sight: NO_GEAR, game: testGame() });

describe('REQ-BOARD-017 a board is checked once when it is built', () => {
  it('REQ-BOARD-017 a valid board keeps its id, map and cells', () => {
    const board = boardWith([{ coordinates: ORIGIN, cellType: 'water' }]);
    expect(board).toMatchObject({ id: 'board-1', mapId: 'silesia' });
    expect(board.cells).toHaveLength(1);
  });

  it('REQ-BOARD-017 refuses a board without an id', () => {
    expect(() => boardWith([], { id: '' })).toThrow(invalid('BOARD_ID_INVALID'));
  });

  it('REQ-BOARD-017 refuses two cells at the same coordinates', () => {
    expect(() => boardWith([{ coordinates: ORIGIN }, { coordinates: { ...ORIGIN } }])).toThrow(
      invalid('CELL_DUPLICATE'),
    );
  });

  it.each([-1, 0.5, Number.NaN])('REQ-BOARD-017 refuses a cell in column %s', (columnIndex) => {
    expect(() => boardWith([{ coordinates: { columnIndex, rowIndex: 0 } }])).toThrow(
      invalid('CELL_COORDINATES_INVALID'),
    );
  });

  it('REQ-BOARD-017 refuses an unknown cell type', () => {
    expect(() => boardWith([{ coordinates: ORIGIN, cellType: 'lava' as never }])).toThrow(
      invalid('CELL_TYPE_UNKNOWN'),
    );
  });

  it('REQ-BOARD-017 refuses an unknown connector side', () => {
    expect(() => boardWith([{ coordinates: ORIGIN, mapConnector: 'UP' as never }])).toThrow(
      invalid('CONNECTOR_UNKNOWN'),
    );
  });
});

describe('REQ-BOARD-015 a connector leads to a cell of an existing board', () => {
  it('REQ-BOARD-015 every drawn board has connectors with a real target', () => {
    const boards = STATIC_DRAWINGS.map((drawing) => buildStaticBoard(drawing).map);
    expect(boards.some(({ cells }) => cells.some(({ mapConnector }) => mapConnector))).toBe(true);
    for (const board of boards) expect(() => assertCatalogueConnectors(board)).not.toThrow();
  });

  it('REQ-BOARD-015 refuses a connector to a board that does not exist', () => {
    const board = boardWith([{ coordinates: EAST, mapConnector: 'E' }], { mapId: 'cave' });
    expect(() => assertCatalogueConnectors(board)).toThrow(invalid('CONNECTOR_BOARD_MISSING'));
  });

  it('REQ-BOARD-015 refuses a connector whose target cell is no connector back', () => {
    const board = boardWith([{ coordinates: EAST, mapConnector: 'E' }]);
    const neighbour = (side: 'W' | undefined) => () => ({
      id: 'next',
      size: FRAME,
      connectorAt: () => side,
    });
    expect(() => assertConnectorTargets(board, neighbour('W'))).not.toThrow();
    expect(() => assertConnectorTargets(board, neighbour(undefined))).toThrow(
      invalid('CONNECTOR_CELL_MISSING'),
    );
  });
});

describe('REQ-BOARD-016 a damaged stored board is refused, never repaired', () => {
  it('REQ-BOARD-016 an untouched document loads', () => {
    expect(loadDocument(caveDocument(() => undefined))).not.toThrow();
  });

  it.each<[string, (board: BoardDocument) => void]>([
    ['a cell key in another format', ({ cells }) => Object.assign(cells, { '1,2': {} })],
    ['a second key of the same cell', ({ cells }) => Object.assign(cells, { '01:2': {} })],
    ['an unknown cell type', ({ cells }) => Object.assign(cells, { '1:2': { cellType: 'lava' } })],
    [
      'a connector to no board',
      ({ cells }) => Object.assign(cells, { '17:8': { mapConnector: 'E' } }),
    ],
  ])('REQ-BOARD-016 refuses %s', (_, change) => {
    expect(loadDocument(caveDocument(change))).toThrow(SaveDocumentInvalidError);
  });

  it('REQ-BOARD-016 a stored visit board with a connector to no board is refused', () => {
    const board = boardDocumentOf(
      boardWith([{ coordinates: EAST, mapConnector: 'E' }], { background: 'ground.png' }).toJSON(),
    );
    const source = { kind: 'VISIT', locationKey: 'cave', worldSeed: 'seed', board } as const;
    expect(() => openBoard({ ...source, mapId: 'visit-1' }, { game: testGame() })).toThrow(
      SaveDocumentInvalidError,
    );
  });

  it('REQ-BOARD-016 there is one text form of a cell key', () => {
    for (const key of ['0:0', '17:8']) expect(cellKeySchema.safeParse(key).success).toBe(true);
    for (const key of ['1,2', '1-2', '01:2', '1:', '-1:2', '1:2:3'])
      expect(cellKeySchema.safeParse(key).success).toBe(false);
  });
});
