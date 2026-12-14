import { afterEach, describe, expect, it } from 'vitest';
import { reactive, toRaw } from 'vue';
import { HexObjectFactory } from '@hexoflat/engine/factory/hex-object-factory';
import { HEXOBJECT_KEYS } from '@hexoflat/engine/registry/hexobjects-registry';
import { createServerWorld } from '@hexoflat/engine/world/hero-presence-test-setup';
import { serializeWorld } from '@hexoflat/engine/world/server-world';
import { diffTiles, snapshotTiles } from '@hexoflat/engine/world/tile-diff';
import type HexMapModel from '@hexoflat/engine/map/models/hex-map-model';
import { NO_GEAR } from '@hexoflat/engine/map/hero-fog-test-setup';
import { cacheServerWorld, openClientWorld, resetWorldSync } from '@/services/player/world-sync';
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

afterEach(resetWorldSync);

describe('REQ-REG-10 served boards share the client session game', () => {
  it('REQ-REG-10 cache probes keep JSON and accepted boards share the registry', () => {
    cachedCamp();
    const first = openClientWorld(readCachedWorld('camping')!);
    const game = servedGameOf(first.map);
    const registered = game.tokens.ids();
    const probe = readCachedWorld('camping')!;
    expect(probe.map.tiles[0]).not.toHaveProperty('tokenId');
    expect(game.tokens.ids()).toEqual(registered);
    expect(game.boardOf(probe.mapId)).toBe(first.map);

    const other = createServerWorld(
      'silesia',
      'map-silesia',
      'game-seed',
      'hero-1',
      NO_GEAR,
      testGame(),
    );
    const second = openClientWorld(serializeWorld(other));
    expect(servedGameOf(second.map)).toBe(game);
    expect(servedGameOf(reactive(first.map) as HexMapModel)).toBe(game);
    for (const token of first.map.tokens.tokens('TOP'))
      expect(game.tokenById(token.id)).toBe(token);
  });

  it('REQ-CMD-04 token notifications redraw visible hexes without registering tokens', () => {
    cachedCamp();
    const served = openClientWorld(readCachedWorld('camping')!);
    const game = servedGameOf(served.map);
    const before = game.tokens.ids();
    const at = { columnIndex: 1, rowIndex: 1 };
    const placement = {
      type: 'TOKEN_PLACED',
      payload: {
        actor: 'CROUPIER',
        boardId: served.mapId,
        tokenId: 'map-game:t901',
        layer: 'TOP',
        at,
      },
    } as const;
    const result = {
      ok: true,
      tileDiffs: [],
      events: [],
      effects: [],
      engagement: null,
      steps: [],
      serverNowMs: null,
      tokenEvents: [
        placement,
        {
          ...placement,
          payload: { ...placement.payload, boardId: 'other', at: { columnIndex: 2, rowIndex: 2 } },
        },
      ],
    };
    expect(applyWorldResult(served.map, result, NO_REPLAY)).toEqual([at]);
    expect(game.tokens.ids()).toEqual(before);
    expect(game.tokenById(placement.payload.tokenId)).toBeNull();
  });

  it('REQ-REG-10 a failed replacement leaves the held board and registry available', () => {
    cachedCamp();
    const document = readCachedWorld('camping')!;
    const served = openClientWorld(document);
    const game = servedGameOf(served.map);
    const before = game.tokens.ids();
    document.map.tiles.push(...document.map.tiles);
    expect(() => openClientWorld(document)).toThrow(
      expect.objectContaining({ code: 'TOKEN_ID_TAKEN' }),
    );
    expect(game.boardOf(served.mapId)).toBe(served.map);
    expect(game.tokens.ids()).toEqual(before);
  });

  it('REQ-REG-10 a diff applied to a reactive board lands in that board’s game', () => {
    const server = cachedCamp();
    const served = openClientWorld(readCachedWorld('camping')!);
    const held = reactive(served.map) as HexMapModel;
    const free = server.map.tiles.find((tile) => tile.isRevealed && !tile.tokenId)!;
    const before = snapshotTiles(server.map);
    putTestToken(server.map, free, HexObjectFactory.create('map-game:t900', HEXOBJECT_KEYS.SWORD));
    const tileDiffs = diffTiles(before, server.map);
    const result = { ok: true, tileDiffs, events: [], effects: [] };
    applyWorldResult(held, result as unknown as Parameters<typeof applyWorldResult>[1], NO_REPLAY);
    const placed = held.tokenAt(free.coordinates)!;
    expect(servedGameOf(held).tokenById('map-game:t900')).toBe(toRaw(placed));
  });
});
