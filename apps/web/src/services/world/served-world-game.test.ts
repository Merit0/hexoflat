import { afterEach, describe, expect, it } from 'vitest';
import { reactive, toRaw } from 'vue';
import { HexObjectFactory } from '@hexoflat/engine/factory/hex-object-factory';
import { HEXOBJECT_KEYS } from '@hexoflat/engine/registry/hexobjects-registry';
import { createServerWorld } from '@hexoflat/engine/world/open-board';
import { serializeWorld } from '@hexoflat/engine/world/server-world';
import { diffTiles, snapshotTiles } from '@hexoflat/engine/world/tile-diff';
import type HexMapModel from '@hexoflat/engine/map/models/hex-map-model';
import { NO_GEAR } from '@hexoflat/engine/map/hero-fog-test-setup';
import { cacheServerWorld, forgetServerWorld } from '@/services/player/world-sync';
import { applyWorldResult, readCachedWorld, servedGameOf, type ReplayDeps } from './served-world';
import { putTestToken, testGame } from '@hexoflat/engine/world/game-boards-test-setup';

const NO_REPLAY = { tileAt: () => null } as unknown as ReplayDeps;

function cachedCamp() {
  const world = createServerWorld(
    'camping',
    'map-game',
    'game-seed',
    'hero-1',
    NO_GEAR,
    testGame(),
  );
  cacheServerWorld('camping', JSON.stringify(serializeWorld(world)));
  return world;
}

function placedTokens(map: HexMapModel) {
  return map.tiles.flatMap((tile) => (tile.hexobject ? [tile.hexobject] : []));
}

afterEach(() => forgetServerWorld('camping'));

describe('REQ-REG-10 every served world owns its game', () => {
  it('REQ-REG-10 each read of the cache builds the board in a game of its own', () => {
    cachedCamp();
    const first = readCachedWorld('camping')!;
    const second = readCachedWorld('camping')!;
    expect(servedGameOf(first.map)).not.toBe(servedGameOf(second.map));
    expect(servedGameOf(reactive(first.map) as HexMapModel)).toBe(servedGameOf(first.map));
    for (const token of placedTokens(first.map))
      expect(servedGameOf(first.map).tokenById(token.id)).toBe(token);
  });

  it('REQ-REG-10 a diff applied to a reactive board lands in that board’s game', () => {
    const server = cachedCamp();
    const served = readCachedWorld('camping')!;
    const held = reactive(served.map) as HexMapModel;
    const free = server.map.tiles.find((tile) => tile.isRevealed && !tile.hexobject)!;
    const before = snapshotTiles(server.map);
    putTestToken(server.map, free, HexObjectFactory.create('map-game:t900', HEXOBJECT_KEYS.SWORD));
    const tileDiffs = diffTiles(before, server.map);
    const result = { ok: true, tileDiffs, events: [], effects: [] };
    applyWorldResult(held, result as unknown as Parameters<typeof applyWorldResult>[1], NO_REPLAY);
    const placed = held.tiles.find((tile) => tile.hexobject?.id === 'map-game:t900')!.hexobject!;
    expect(servedGameOf(held).tokenById('map-game:t900')).toBe(toRaw(placed));
  });
});
