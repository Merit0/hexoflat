import { describe, expect, it } from 'vitest';
import {
  archerArc,
  BATTLE_CENTRE,
  battleDistance,
  battleHexFromCentreOffset,
  battleStableKey,
  compareBattleHexes,
  directionIndex,
  hexInDirection,
  hexNeighbours,
  placeInBattleFrame,
} from './hex-battle-geom';
import { BOARD_COLUMNS, BOARD_ROWS } from '../boards/board-size';
import { coordinateKey } from '../utils/hex-utils';
import { parseCoordinateKey } from '../boards/board-cell-map';

const EAST = { columnIndex: 10, rowIndex: 8 };

describe('battle hex geometry', () => {
  it('lists six neighbours, each one step away', () => {
    const around = hexNeighbours(BATTLE_CENTRE);
    expect(around).toHaveLength(6);
    expect(around.every((h) => battleDistance(h, BATTLE_CENTRE) === 1)).toBe(true);
  });

  it('measures distance on the frame', () => {
    expect(battleDistance(BATTLE_CENTRE, { columnIndex: 10, rowIndex: 7 })).toBe(2);
    expect(battleDistance({ columnIndex: 6, rowIndex: 9 }, { columnIndex: 10, rowIndex: 7 })).toBe(
      5,
    );
  });

  it('round-trips hex keys', () => {
    expect(parseCoordinateKey(coordinateKey({ columnIndex: 8, rowIndex: 11 }))).toEqual({
      columnIndex: 8,
      rowIndex: 11,
    });
  });

  it('finds the direction to a neighbour and walks back along it', () => {
    const north = { columnIndex: 9, rowIndex: 7 };
    const index = directionIndex(BATTLE_CENTRE, north);
    expect(hexInDirection(BATTLE_CENTRE, index)).toEqual(north);
    expect(directionIndex(BATTLE_CENTRE, { columnIndex: 11, rowIndex: 8 })).toBe(-1);
  });

  it('gives the archer arc as the side facing the archer plus its two neighbours', () => {
    const arc = archerArc(BATTLE_CENTRE, { columnIndex: 12, rowIndex: 8 });
    expect(arc).toHaveLength(3);
    expect(arc).toContainEqual(EAST);
    expect(arc.every((h) => battleDistance(h, BATTLE_CENTRE) === 1)).toBe(true);
    expect(arc.every((h) => battleDistance(h, EAST) <= 1)).toBe(true);
  });

  it('puts the battle centre at the centre of the 18x17 board frame', () => {
    expect(BATTLE_CENTRE).toEqual({
      columnIndex: Math.floor(BOARD_COLUMNS / 2),
      rowIndex: Math.floor(BOARD_ROWS / 2),
    });
  });

  it('places the centre of a 13x11 area on the battle centre and keeps every step', () => {
    const areaCentre = { columnIndex: 6, rowIndex: 5 };
    expect(placeInBattleFrame(areaCentre, areaCentre)).toEqual(BATTLE_CENTRE);
    for (let rowIndex = 0; rowIndex < 11; rowIndex++) {
      for (let columnIndex = 0; columnIndex < 13; columnIndex++) {
        const placed = placeInBattleFrame(areaCentre, { columnIndex, rowIndex });
        expect(placed.columnIndex).toBeGreaterThanOrEqual(0);
        expect(placed.columnIndex).toBeLessThan(BOARD_COLUMNS);
        expect(placed.rowIndex).toBeGreaterThanOrEqual(0);
        expect(placed.rowIndex).toBeLessThan(BOARD_ROWS);
        expect(battleDistance(placed, BATTLE_CENTRE)).toBe(
          battleDistance({ columnIndex, rowIndex }, areaCentre),
        );
      }
    }
  });

  it('keeps the stable key and the order of the saved battles', () => {
    expect(battleStableKey(BATTLE_CENTRE)).toBe('0,0');
    expect(battleStableKey(EAST)).toBe('1,0');
    expect(battleHexFromCentreOffset({ q: -1, r: 1 })).toEqual({ columnIndex: 8, rowIndex: 9 });
    const hexes = [EAST, BATTLE_CENTRE, { columnIndex: 8, rowIndex: 9 }];
    expect([...hexes].sort(compareBattleHexes).map(battleStableKey)).toEqual([
      '-1,1',
      '0,0',
      '1,0',
    ]);
  });
});
