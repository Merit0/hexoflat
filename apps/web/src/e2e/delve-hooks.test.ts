import { createPinia, setActivePinia } from 'pinia';
import { describe, expect, it } from 'vitest';
import { HexObjectFactory } from '@hexoflat/engine/factory/hex-object-factory';
import HexMapModel from '@hexoflat/engine/map/models/hex-map-model';
import { HexTileModel } from '@hexoflat/engine/map/models/hex-tile-model';
import { HEXOBJECT_KEYS } from '@hexoflat/engine/registry/hexobjects-registry';
import { useHeroStore } from '@/stores/hero-store';
import { useWorldMapStore } from '@/stores/world-map-store';
import { delveTestApi } from './delve-hooks';

function floor(columnIndex: number, rowIndex: number): HexTileModel {
  const tile = new HexTileModel();
  tile.coordinates = { columnIndex, rowIndex };
  tile.isRevealed = true;
  return tile;
}

describe('the delve step test hook', () => {
  it.each([false, true])('chooses a step with the safe floor blocked = %s', (blocked) => {
    setActivePinia(createPinia());
    const arrival = floor(1, 11);
    const watched = floor(2, 11);
    const safe = floor(2, 12);
    safe.movementBlocked = blocked;
    const watcher = floor(3, 9);
    watcher.isRevealed = false;
    watcher.hexobject = HexObjectFactory.create(HEXOBJECT_KEYS.SKELETON_PACK, watcher.coordinates);

    const world = useWorldMapStore();
    world.currentLocationKey = 'cave';
    const map = new HexMapModel();
    map.tiles = [arrival, watched, safe, watcher];
    world.map = map;
    useHeroStore().heroCoordinates = arrival.coordinates;

    expect(delveTestApi.findDelveStep()).toEqual(blocked ? watched.coordinates : safe.coordinates);
  });
});
