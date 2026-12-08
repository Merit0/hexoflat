import { describe, expect, it } from 'vitest';
import { HexMapBuilder } from './builders/hex-map-builder';
import { coordinateKey } from '../utils/hex-utils';
import { initFog, revealEntryTile } from './fog-service';
import { revealHeroSight } from './hero-fog';
import { NO_GEAR } from './hero-fog-test-setup';
import { testGame } from '../world/game-boards-test-setup';

function buildMap(width = 5, height = 5) {
  const map = new HexMapBuilder(testGame()).name('fog-test').width(width).height(height).build();
  for (const tile of map.tiles) tile.isRevealed = false;
  return map;
}

describe('initFog', () => {
  it('hides every tile when the map has no ALL_REVEALED policy', () => {
    const map = buildMap();
    for (const tile of map.tiles) tile.isRevealed = true;

    initFog(map);

    expect(map.tiles.every((tile) => !tile.isRevealed)).toBe(true);
  });

  it('reveals every tile when the policy says so', () => {
    const map = buildMap();
    map.fogPolicy = 'ALL_REVEALED';

    initFog(map);

    expect(map.tiles.every((tile) => tile.isRevealed)).toBe(true);
  });

  it('reports every tile as touched, so the renderer redraws the whole map', () => {
    const map = buildMap(3, 3);

    expect(initFog(map)).toHaveLength(map.tiles.length);
  });
});

describe('revealHeroSight', () => {
  it('A01 characterization: reveals seven tiles at the center and reports them again on a repeated reveal', () => {
    const map = buildMap(9, 9);
    const hero = { columnIndex: 4, rowIndex: 4 };
    const first = revealHeroSight(map, hero, NO_GEAR);
    expect(first).toHaveLength(7);
    expect(revealHeroSight(map, hero, NO_GEAR)).toEqual(first);
    expect(map.tiles.filter((tile) => tile.isRevealed)).toHaveLength(7);
  });

  it('reveals the hero tile and its neighbours, and nothing else', () => {
    const map = buildMap();
    const hero = { columnIndex: 2, rowIndex: 2 };

    const revealed = revealHeroSight(map, hero, NO_GEAR);

    const revealedKeys = new Set(revealed.map(coordinateKey));
    expect(revealedKeys.has(coordinateKey(hero))).toBe(true);
    expect(revealed.length).toBeLessThan(map.tiles.length);
    for (const tile of map.tiles) {
      expect(tile.isRevealed).toBe(revealedKeys.has(coordinateKey(tile.coordinates)));
    }
  });

  it('only reports tiles that exist, so a corner hero reveals fewer', () => {
    const map = buildMap();

    const corner = revealHeroSight(map, { columnIndex: 0, rowIndex: 0 }, NO_GEAR);
    const middle = revealHeroSight(map, { columnIndex: 2, rowIndex: 2 }, NO_GEAR);

    expect(corner.length).toBeLessThan(middle.length);
  });

  it('returns nothing when the hero stands off the map', () => {
    const map = buildMap();

    expect(revealHeroSight(map, { columnIndex: 99, rowIndex: 99 }, NO_GEAR)).toEqual([]);
  });
});

describe('revealEntryTile', () => {
  it('returns null when the map declares no entry placement', () => {
    const map = buildMap();
    map.config = [];

    expect(revealEntryTile(map)).toBeNull();
  });

  it('reveals the DEFAULT entrance in preference to a SECRET one', () => {
    const map = buildMap();
    const secret = { columnIndex: 0, rowIndex: 0 };
    const primary = { columnIndex: 1, rowIndex: 1 };
    map.config = [
      { coordinates: [secret], entry: { type: 'SECRET' } },
      { coordinates: [primary], entry: { type: 'DEFAULT' } },
    ] as typeof map.config;

    expect(revealEntryTile(map)).toEqual(primary);
  });

  it('falls back to the SECRET entrance when there is no DEFAULT one', () => {
    const map = buildMap();
    const secret = { columnIndex: 0, rowIndex: 1 };
    map.config = [{ coordinates: [secret], entry: { type: 'SECRET' } }] as typeof map.config;

    expect(revealEntryTile(map)).toEqual(secret);
  });
});
