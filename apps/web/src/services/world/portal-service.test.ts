import { describe, expect, it } from 'vitest';
import { HexMapBuilder } from '@hexoflat/engine/map/builders/hex-map-builder';
import { HexObjectFactory } from '@hexoflat/engine/factory/hex-object-factory';
import { HEXOBJECT_KEYS } from '@hexoflat/engine/registry/hexobjects-registry';
import { hexDistance } from '@hexoflat/engine/utils/hex-utils';
import { findPortalSpot } from './portal-service';
import { fixtureTokenId } from '@hexoflat/engine/boards/token-ids-test-setup';
import { putTestToken, testGame } from '@hexoflat/engine/world/game-boards-test-setup';

function buildMap() {
  return new HexMapBuilder(testGame()).name('portal').width(5).height(5).build();
}

describe('portal-service', () => {
  it('returns the wanted hex when it is free ground', () => {
    const map = buildMap();
    const wanted = map.tiles[12].coordinates;

    expect(findPortalSpot(map, wanted)).toEqual(wanted);
  });

  it('falls back to the nearest free ground hex when the wanted one is taken', () => {
    const map = buildMap();
    const wanted = map.tiles[12].coordinates;
    putTestToken(
      map,
      map.tiles[12],
      HexObjectFactory.create(fixtureTokenId(HEXOBJECT_KEYS.COINS, wanted), HEXOBJECT_KEYS.COINS),
    );

    const spot = findPortalSpot(map, wanted)!;

    expect(hexDistance(spot, wanted)).toBe(1);
  });

  it('skips hexes in the occupied list', () => {
    const map = buildMap();
    const wanted = map.tiles[12].coordinates;

    expect(findPortalSpot(map, wanted, [wanted])).not.toEqual(wanted);
  });
});
