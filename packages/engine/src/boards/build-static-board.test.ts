import { describe, expect, it } from 'vitest';
import { SILESIA_BOARD } from '../content/boards/static/silesia';
import { buildStaticBoard } from './build-static-board';
import { BOARD_COLUMNS, BOARD_ROWS } from './board-size';
import { coordinateKey } from '../utils/hex-utils';
import { productionGame, testGame } from '../world/game-boards-test-setup';
import { tokensOnBoard } from '../world/token-commands';

describe('buildStaticBoard', () => {
  it('frames silesia with impassable mountains: almost the whole 18x17 frame is tiles and the corners are empty', () => {
    const { map } = buildStaticBoard(SILESIA_BOARD, undefined, testGame());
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

  it('keeps the terrain when token kinds are disabled', () => {
    const { map } = buildStaticBoard(SILESIA_BOARD, undefined, productionGame());

    expect(map.cells.some((tile) => tile.terrain === 'mountain')).toBe(true);
    expect(map.cells.some((tile) => tile.terrain === 'water')).toBe(true);
    expect(tokensOnBoard(map)).toEqual([]);
  });

  it('is identical on every call and its drawingHash is stable', () => {
    const first = buildStaticBoard(SILESIA_BOARD, undefined, testGame());
    const second = buildStaticBoard(SILESIA_BOARD, undefined, testGame());

    expect(first.descriptor.drawingHash).toBe(second.descriptor.drawingHash);
    expect(first.map.cells.length).toBe(second.map.cells.length);
  });

  it('defaults to FOG but honors an explicit fogPolicy', () => {
    expect(buildStaticBoard(SILESIA_BOARD, undefined, testGame()).map.fogPolicy).toBe('FOG');
    expect(buildStaticBoard(SILESIA_BOARD, 'ALL_REVEALED', testGame()).map.fogPolicy).toBe(
      'ALL_REVEALED',
    );
  });
});
