import { describe, expect, it } from 'vitest';
import { SILESIA_BOARD } from '../content/boards/static/silesia';
import { buildStaticBoard } from './build-static-board';
import { BOARD_COLUMNS, BOARD_ROWS } from '../boards/board-size';
import { coordinateKey } from '../utils/hex-utils';

describe('buildStaticBoard', () => {
  it('frames silesia with impassable mountains: almost the whole 18x17 frame is tiles and the corners are empty', () => {
    const { map } = buildStaticBoard(SILESIA_BOARD);
    const byKey = new Map(map.cells.map((tile) => [coordinateKey(tile.coordinates), tile]));

    expect(map.width).toBe(BOARD_COLUMNS);
    expect(map.height).toBe(BOARD_ROWS);
    expect(map.cells.length).toBeGreaterThan(BOARD_COLUMNS * BOARD_ROWS * 0.9);
    expect(map.cells.length).toBeLessThan(BOARD_COLUMNS * BOARD_ROWS);
    for (const corner of [
      { columnIndex: 0, rowIndex: 0 },
      { columnIndex: BOARD_COLUMNS - 1, rowIndex: 0 },
      { columnIndex: 0, rowIndex: BOARD_ROWS - 1 },
      { columnIndex: BOARD_COLUMNS - 1, rowIndex: BOARD_ROWS - 1 },
    ]) {
      expect(byKey.has(coordinateKey(corner)), 'corner should be empty').toBe(false);
    }
  });

  it('turns the drawn mountains and water into terrain', () => {
    const { map } = buildStaticBoard(SILESIA_BOARD);

    expect(map.cells.some((tile) => tile.cellType === 'mountain')).toBe(true);
    expect(map.cells.some((tile) => tile.cellType === 'water')).toBe(true);
  });

  it('is identical on every call and its drawingHash is stable', () => {
    const first = buildStaticBoard(SILESIA_BOARD);
    const second = buildStaticBoard(SILESIA_BOARD);

    expect(first.descriptor.drawingHash).toBe(second.descriptor.drawingHash);
    expect(first.map.cells.length).toBe(second.map.cells.length);
  });

  it('defaults to FOG but honors an explicit fogPolicy', () => {
    expect(buildStaticBoard(SILESIA_BOARD).map.fogPolicy).toBe('FOG');
    expect(buildStaticBoard(SILESIA_BOARD, 'ALL_REVEALED').map.fogPolicy).toBe('ALL_REVEALED');
  });
});
