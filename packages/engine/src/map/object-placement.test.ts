import { exploreCells, isExplored } from '../world/exploration-test-setup';
import { describe, expect, it } from 'vitest';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { deriveStream } from '../utils/random-seeded';
import type HexMapModel from './models/hex-map-model';
import type { CellGeometry, HexTileModel } from './models/hex-tile-model';
import { placeMapObject, planObjectPlacement } from './object-placement';
import { fixtureTokenId } from '../world/token-ids-test-setup';
import { putTestToken, testBoard, testCell } from '../world/game-boards-test-setup';
import { tokenOn } from '../world/token-commands';

function mapOf(columns: readonly number[] = [0, 1, 2, 3]) {
  const cells = columns.map((columnIndex) => testCell({ columnIndex, rowIndex: 0 }));
  return withEvenColumnsExplored(testBoard({ cells }));
}

function withEvenColumnsExplored(map: HexMapModel) {
  exploreCells(
    map,
    ...map.cells
      .map(({ coordinates }) => coordinates)
      .filter(({ columnIndex }) => columnIndex % 2 === 0),
  );
  return map;
}

describe('map object placement', () => {
  it('chooses deterministically independent of tile order and preserves fog', () => {
    const first = mapOf();
    const second = mapOf([3, 2, 1, 0]);
    const fog = first.cells.map((tile) => isExplored(first, tile.coordinates));
    const request = () => ({
      strategy: 'random-empty' as const,
      random: deriveStream('seed', 'token'),
    });
    const a = placeMapObject(first, HEXOBJECT_KEYS.TREASURE_MAP, request());
    const b = placeMapObject(second, HEXOBJECT_KEYS.TREASURE_MAP, request());
    expect(a.ok).toBe(true);
    expect(b.ok && a.ok && b.coordinates).toEqual(a.ok && a.coordinates);
    expect(first.cells.map((tile) => isExplored(first, tile.coordinates))).toEqual(fog);
  });

  it('refuses an occupied cell for the empty strategy and leaves its token', () => {
    const map = mapOf();
    const tile = map.cells[0];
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
    const drawn: CellGeometry[] = [
      { coordinates: { columnIndex: 0, rowIndex: 0 }, cellType: 'water' },
      { coordinates: { columnIndex: 1, rowIndex: 0 }, mapConnector: 'N' },
    ];
    const map = withEvenColumnsExplored(testBoard({ width: 4, height: 1, drawn }));
    const before = map.toJSON();
    const restrictions = {
      occupied: [map.cells[2].coordinates],
      eligible: (tile: HexTileModel) => tile !== map.cells[3],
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
