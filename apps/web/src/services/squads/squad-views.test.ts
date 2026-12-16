import { tokenOn } from '@hexoflat/engine/world/token-commands';
import { describe, expect, it, vi } from 'vitest';
import { contentKey } from '@hexoflat/engine/content/content-keys';
import { shallowReactive } from 'vue';
import { HexObjectFactory } from '@hexoflat/engine/factory/hex-object-factory';
import HexMapModel from '@hexoflat/engine/map/models/hex-map-model';
import type { HexTileModel } from '@hexoflat/engine/map/models/hex-tile-model';
import { HEXOBJECT_KEYS, type THexobjectKey } from '@hexoflat/engine/registry/hexobjects-registry';
import type { LocationKey } from '@hexoflat/engine/registry/location-key';
import { asSquad } from '@hexoflat/engine/squads/squad-state';
import { useSquadViews } from './squad-views';
import { fixtureTokenId } from '@hexoflat/engine/boards/token-ids-test-setup';
import {
  putTestToken,
  testBoard,
  testCell,
  testTokens,
} from '@hexoflat/engine/world/game-boards-test-setup';

const world = shallowReactive<{
  map: HexMapModel;
  currentLocationKey: LocationKey;
  dirtyTick: number;
}>({
  map: testTokens().adopt(new HexMapModel()),
  currentLocationKey: 'silesia',
  dirtyTick: 0,
});

vi.mock('@/stores/world-map-store', () => ({ useWorldMapStore: () => world }));

function tile(columnIndex: number, rowIndex: number, key?: THexobjectKey): HexTileModel {
  const cells = testBoard();
  const tile = testCell(cells);
  tile.coordinates = { columnIndex, rowIndex };
  tile.isRevealed = true;
  if (key)
    putTestToken(cells, tile, HexObjectFactory.create(fixtureTokenId(key, tile.coordinates), key));
  return tile;
}

function board(location: LocationKey, tiles: HexTileModel[]) {
  const map = testTokens().adopt(new HexMapModel());
  map.tiles = tiles;
  world.map = map;
  world.currentLocationKey = location;
  return useSquadViews().watched;
}

describe('squad watch overlay data', () => {
  it('uses the surface archer’s token radius', () => {
    const archer = tile(2, 2, contentKey('archer-watch'));
    const adjacent = tile(3, 2);
    const distant = tile(4, 2);
    const wall = tile(2, 3, HEXOBJECT_KEYS.STONE_WALL);
    const watched = board('silesia', [archer, adjacent, distant, wall]);
    asSquad(tokenOn(world.map, archer))!.creature.visionRange = 1;

    expect(watched.value).toEqual({
      inDelve: false,
      hexes: [archer.coordinates, adjacent.coordinates, wall.coordinates],
    });
  });

  it('adds and clears the zone as its token is revealed and removed', () => {
    const squad = tile(2, 2, HEXOBJECT_KEYS.SKELETON_PACK);
    const adjacent = tile(3, 2);
    const distant = tile(4, 2);
    const watched = board('cave', [squad, adjacent, distant]);
    squad.isRevealed = false;
    const creature = asSquad(tokenOn(world.map, squad))!.creature;
    creature.visionRange = 1;
    creature.squad.watcher = true;

    expect(watched.value).toEqual({ inDelve: true, hexes: [] });

    squad.isRevealed = true;
    world.dirtyTick += 1;
    expect(watched.value.hexes).toEqual([squad.coordinates, adjacent.coordinates]);

    putTestToken(world.map, squad, null);
    world.dirtyTick += 1;
    expect(watched.value.hexes).toEqual([]);
  });

  it('paints the union of revealed squads’ zones on existing hexes through fog', () => {
    const west = tile(2, 2, HEXOBJECT_KEYS.LONE_SKELETON);
    const east = tile(6, 2, HEXOBJECT_KEYS.BONE_COURT);
    const overlap = tile(4, 2);
    const hiddenArcher = tile(10, 2, contentKey('archer-watch'));
    const nearHiddenArcher = tile(9, 2);
    overlap.isRevealed = false;
    hiddenArcher.isRevealed = false;
    const watched = board('cave', [west, east, overlap, hiddenArcher, nearHiddenArcher]);
    asSquad(tokenOn(world.map, west))!.creature.squad.watcher = true;
    asSquad(tokenOn(world.map, east))!.creature.squad.watcher = true;

    expect(watched.value.hexes).toEqual([west.coordinates, east.coordinates, overlap.coordinates]);

    putTestToken(world.map, west, null);
    world.dirtyTick += 1;
    expect(watched.value.hexes).toEqual([east.coordinates, overlap.coordinates]);
  });
});
