import { describe, expect, it } from 'vitest';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { deriveStream } from '../utils/random-seeded';
import HexMapModel from './models/hex-map-model';
import { HexTileModel } from './models/hex-tile-model';
import { placeMapObject, planObjectPlacement } from './object-placement';
import { fixtureTokenId } from '../boards/token-ids-test-setup';
import { putTestToken, testTokens } from '../world/game-boards-test-setup';
import { tokenOn } from '../world/token-commands';

function mapOf() {
  const map = testTokens().adopt(new HexMapModel());
  map.tokenIds = { boardId: 'placement', next: 1 };
  map.tiles = Array.from({ length: 4 }, (_, columnIndex) => {
    const tile = new HexTileModel();
    tile.coordinates = { columnIndex, rowIndex: 0 };
    tile.isRevealed = columnIndex % 2 === 0;
    return tile;
  });
  return map;
}

describe('map object placement', () => {
  it('chooses deterministically independent of tile order and preserves fog', () => {
    const first = mapOf();
    const second = mapOf();
    second.tiles.reverse();
    const fog = first.tiles.map((tile) => tile.isRevealed);
    const request = () => ({
      strategy: 'random-empty' as const,
      random: deriveStream('seed', 'token'),
    });
    const a = placeMapObject(first, HEXOBJECT_KEYS.TREASURE_MAP, request());
    const b = placeMapObject(second, HEXOBJECT_KEYS.TREASURE_MAP, request());
    expect(a.ok).toBe(true);
    expect(b.ok && a.ok && b.coordinates).toEqual(a.ok && a.coordinates);
    expect(first.tiles.map((tile) => tile.isRevealed)).toEqual(fog);
  });

  it('refuses an occupied cell for the empty strategy and leaves its token', () => {
    const map = mapOf();
    const tile = map.tiles[0];
    putTestToken(
      map,
      tile,
      HexObjectFactory.create(
        fixtureTokenId(HEXOBJECT_KEYS.CAVE_ENTRANCE, tile.coordinates),
        HEXOBJECT_KEYS.CAVE_ENTRANCE,
      ),
    );
    const original = tokenOn(map, tile);
    expect(
      placeMapObject(map, HEXOBJECT_KEYS.TREASURE_MAP, {
        strategy: 'empty',
        coordinates: tile.coordinates,
      }).ok,
    ).toBe(false);
    expect(tokenOn(map, tile)).toBe(original);
  });

  it('refuses missing coordinates, occupied hero hexes, blocked terrain and reserved exits', () => {
    const map = mapOf();
    map.tiles[0].terrain = 'water';
    map.tiles[1].exit = 'N';
    const before = map.toJSON();
    const restrictions = {
      occupied: [map.tiles[2].coordinates],
      eligible: (tile: HexTileModel) => tile !== map.tiles[3],
    };
    expect(
      planObjectPlacement(map, { strategy: 'random-empty', random: () => 0 }, restrictions),
    ).toEqual({ ok: false, reason: 'NO_ELIGIBLE_HEX' });
    expect(
      planObjectPlacement(map, { strategy: 'empty', coordinates: { columnIndex: 50, rowIndex: 0 } })
        .ok,
    ).toBe(false);
    expect(map.toJSON()).toEqual(before);
  });
});
