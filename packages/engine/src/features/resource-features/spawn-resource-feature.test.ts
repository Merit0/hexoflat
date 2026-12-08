import { describe, expect, it } from 'vitest';
import { HexMapBuilder } from '../../map/builders/hex-map-builder';
import { HexObjectFactory } from '../../factory/hex-object-factory';
import { HEXOBJECT_KEYS } from '../../registry/hexobjects-registry';
import type { HexTileModel } from '../../map/models/hex-tile-model';
import { SpawnResourceFeature } from './spawn-resource-feature';
import { fixtureTokenId } from '../../boards/token-ids-test-setup';
import { putTestToken, testGame } from '../../world/game-boards-test-setup';
import { tokenOn } from '../../world/token-commands';
import type HexMapModel from '../../map/models/hex-map-model';

function mapWithDueSpawner() {
  const map = new HexMapBuilder(testGame()).name('regrow').width(1).height(1).build();
  const tile = map.tiles[0];
  putTestToken(map, tile, null);
  tile.resourceSpawner = {
    proto: { hexobjectKey: HEXOBJECT_KEYS.TREE },
    regrowMs: 1000,
    nextSpawnAt: 0,
    enabled: true,
  };
  return { map, tile };
}

function keyOn(map: HexMapModel, tile: HexTileModel): string | undefined {
  return tokenOn(map, tile)?.hexobjectKey;
}

describe('SpawnResourceFeature', () => {
  it('regrows a resource on an empty hex once its timer has elapsed', () => {
    const { map, tile } = mapWithDueSpawner();

    expect(new SpawnResourceFeature(map).spawn(10)).toBe(true);

    expect(keyOn(map, tile)).toBe(HEXOBJECT_KEYS.TREE);
    expect(tile.resourceSpawner?.nextSpawnAt).toBeNull();
  });

  it('does not regrow while another hexobject, such as a return portal, stands on the hex', () => {
    const { map, tile } = mapWithDueSpawner();
    putTestToken(
      map,
      tile,
      HexObjectFactory.create(
        fixtureTokenId(HEXOBJECT_KEYS.RETURN_PORTAL, tile.coordinates),
        HEXOBJECT_KEYS.RETURN_PORTAL,
      ),
    );

    expect(new SpawnResourceFeature(map).spawn(10)).toBe(false);

    expect(keyOn(map, tile)).toBe(HEXOBJECT_KEYS.RETURN_PORTAL);
    expect(tile.resourceSpawner?.nextSpawnAt).toBe(0);
  });

  it('regrows once the blocking hexobject is gone', () => {
    const { map, tile } = mapWithDueSpawner();
    putTestToken(
      map,
      tile,
      HexObjectFactory.create(
        fixtureTokenId(HEXOBJECT_KEYS.RETURN_PORTAL, tile.coordinates),
        HEXOBJECT_KEYS.RETURN_PORTAL,
      ),
    );
    new SpawnResourceFeature(map).spawn(10);

    putTestToken(map, tile, null);

    expect(new SpawnResourceFeature(map).spawn(20)).toBe(true);
    expect(keyOn(map, tile)).toBe(HEXOBJECT_KEYS.TREE);
  });
});
