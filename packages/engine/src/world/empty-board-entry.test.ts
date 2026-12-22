import { heroCellOf } from './hero-presence';
import { describe, expect, it } from 'vitest';
import { canEnter, HERO_ARRIVAL } from '../boards/board-queries';
import { NO_GEAR } from './hero-sight-test-setup';
import { LOCATION_KEYS } from '../registry/location-key';
import { coordinateKey } from '../utils/hex-utils';
import { testGame } from './game-boards-test-setup';
import { createServerWorld } from './hero-presence-test-setup';
import { boardCellsWithTokens, tokensOnBoard } from './token-commands';

describe('BOARD-EMPTY every board opens empty and the hero still enters it', () => {
  it.each(LOCATION_KEYS)(
    'BOARD-EMPTY %s holds no token but the hero and stands the hero on a free cell',
    (key) => {
      const world = createServerWorld(key, `${key}-1`, 'empty-seed', 'hero-1', NO_GEAR, testGame());
      expect(tokensOnBoard(world.map).map(({ id }) => id)).toEqual(['hero-1']);
      const at = heroCellOf(world)!;
      const cell = world.map.cells.find(
        (tile) => coordinateKey(tile.coordinates) === coordinateKey(at),
      );
      expect(canEnter(cell, HERO_ARRIVAL, boardCellsWithTokens(world.map))).toBe(true);
    },
  );

  it('BOARD-EMPTY the same seed gives the same entry cell', () => {
    const first = createServerWorld(
      'camping',
      'camping-1',
      'seed-a',
      'hero-1',
      NO_GEAR,
      testGame(),
    );
    const again = createServerWorld(
      'camping',
      'camping-1',
      'seed-a',
      'hero-1',
      NO_GEAR,
      testGame(),
    );
    expect(heroCellOf(again)).toEqual(heroCellOf(first));
  });
});
