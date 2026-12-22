import { describe, expect, it } from 'vitest';
import { BoardCatalogueError } from '../boards/board-catalogue-error';
import { freeCellNearExit } from '../boards/board-queries';
import { STATIC_DRAWINGS, type StaticBoardDrawing } from '../content/boards';
import { EDimension } from '../dimensions/dimensions';
import { coordinateKey, getHexNeighbors } from '../utils/hex-utils';
import { buildStaticBoard } from './build-static-board';
import { walledInExits } from './walled-in-gates';

function drawing(id: string, rows: string[]): StaticBoardDrawing {
  return {
    id,
    dimension: EDimension.EARTH,
    background: '',
    legend: {},
    rows,
  };
}

const WALLED_EXIT = drawing('walled-exit', ['~ ^ ^ ~', ' ^ > ^ ~', '~ ^ ^ ~']);
const OPEN_EXIT = drawing('open-exit', ['~ ^ . ~', ' ^ > ^ ~', '~ ^ ^ ~']);

describe('M11 a walled-in exit is a load error', () => {
  it('a static drawing whose exit has no standable neighbour fails at load', () => {
    expect(() => buildStaticBoard(WALLED_EXIT)).toThrow(BoardCatalogueError);
    expect(() => buildStaticBoard(WALLED_EXIT)).toThrow(/EXIT_WALLED_IN: .*"walled-exit".*1:1/);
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
