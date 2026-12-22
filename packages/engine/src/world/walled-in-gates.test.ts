import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BoardCatalogueError } from '../boards/board-catalogue-error';
import { freeCellNearExit } from './cell-entry';
import { STATIC_DRAWINGS, type StaticBoardDrawing } from '../content/boards';
import type * as Catalogue from '../content/boards/board-catalogue';
import { SILESIA_SOUTH_BOARD } from '../content/boards/static/silesia-south';
import { validateContent } from '../content/validate-content';
import { EDimension } from '../dimensions/dimensions';
import { coordinateKey, getHexNeighbors } from '../utils/hex-utils';
import { buildStaticBoard } from '../board-setup/build-static-board';
import { assertExitsStandable, walledInExits } from './walled-in-gates';

function drawing(id: string, rows: string[]): StaticBoardDrawing {
  return {
    id,
    dimension: EDimension.EARTH,
    background: '',
    legend: {},
    rows,
  };
}

const WALLED_EXIT = drawing('walled-exit', ['~ > ^ ~', ' ^ ^ ^ ~']);
const WALLED_SOUTH: StaticBoardDrawing = {
  ...SILESIA_SOUTH_BOARD,
  rows: SILESIA_SOUTH_BOARD.rows.map((row) => row.replace('K K . . A', 'K K ^ ^ A')),
};
const WALLED_SOUTH_REFUSAL =
  'EXIT_WALLED_IN: static drawing "silesia-south": exit N at 8:0 has no cell to stand on beside it';
const CATALOGUE = '../content/boards/board-catalogue';
const OPEN_EXIT = drawing('open-exit', ['~ > . ~', ' ^ ^ ^ ~']);

describe('M11 a walled-in exit is a load error', () => {
  it('a board whose exit has no standable neighbour is refused', () => {
    const { map } = buildStaticBoard(WALLED_EXIT);

    expect(() => assertExitsStandable(map, WALLED_EXIT.id)).toThrow(BoardCatalogueError);
    expect(() => assertExitsStandable(map, WALLED_EXIT.id)).toThrow(
      /EXIT_WALLED_IN: .*"walled-exit".*1:0/,
    );
  });

  it('an exit with one standable neighbour loads, and the hero lands beside it', () => {
    const { map } = buildStaticBoard(OPEN_EXIT);
    const exit = map.cells.find((tile) => tile.mapConnector)!;
    expect(walledInExits(map)).toEqual([]);
    expect(getHexNeighbors(exit.coordinates).map(coordinateKey)).toContain(
      coordinateKey(freeCellNearExit(map)!),
    );
  });

  it('every exit on every static drawing has a cell to stand on beside it', () => {
    const maps = STATIC_DRAWINGS.map((board) => buildStaticBoard(board).map);
    expect(
      maps.flatMap((map) => map.cells.filter((tile) => tile.mapConnector)).length,
    ).toBeGreaterThan(0);
    for (const map of maps) expect(walledInExits(map)).toEqual([]);
  });
});

describe('REQ-BOARD-WALL-01 saving a drawing in the editor checks its exits', () => {
  it('REQ-BOARD-WALL-01 the content check refuses the saved drawing with EXIT_WALLED_IN', () => {
    const others = STATIC_DRAWINGS.filter(({ id }) => id !== WALLED_SOUTH.id);

    expect(() => validateContent([...others, WALLED_SOUTH])).toThrow(WALLED_SOUTH_REFUSAL);
  });
});

describe('REQ-BOARD-WALL-02 the API start checks the exits of the catalogue', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.doMock(CATALOGUE, async (importOriginal) => {
      const original = await importOriginal<typeof Catalogue>();
      const south = original.surfaceBoard('Silesia South', WALLED_SOUTH, { x: 0, y: 1 });
      return {
        ...original,
        BOARD_CATALOGUE: { ...original.BOARD_CATALOGUE, 'silesia-south': south },
      };
    });
  });
  afterEach(() => vi.doUnmock(CATALOGUE));

  it('REQ-BOARD-WALL-02 the default content check fails with EXIT_WALLED_IN', async () => {
    const startup = await import('../content/validate-content');

    expect(() => startup.validateContent()).toThrow(WALLED_SOUTH_REFUSAL);
  });
});
