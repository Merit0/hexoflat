import { describe, expect, it } from 'vitest';

import { NO_GEAR } from '../map/hero-fog-test-setup';
import type HexMapModel from '../map/models/hex-map-model';
import { TokenRegistry } from '../map/models/token-registry';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { moveTokenBetweenBoards, testGame } from './game-boards-test-setup';
import { JOURNEY_SCENARIOS } from './journey-scenarios-test-setup';
import { createServerWorldWithoutHero } from './hero-presence-test-setup';
import type { ServerWorld } from './server-world';
import { tokenIdOn, tokenOn, tokensOnBoard } from './token-commands';

function placed(map: HexMapModel) {
  return map.tiles.flatMap((tile) =>
    [tokenOn(map, tile), tokenOn(map, tile, 'COVERED'), tokenOn(map, tile, 'ACTOR')].flatMap(
      (object) => (object ? [object] : []),
    ),
  );
}

function heldObjects(value: unknown, seen = new Set<unknown>()): boolean {
  if (typeof value !== 'object' || value === null || seen.has(value)) return false;
  if (value instanceof TokenRegistry) return false;
  seen.add(value);
  if ('hexobjectKey' in value) return true;
  const inner = value instanceof Map ? [...value.values()] : Object.values(value);
  return inner.some((item) => heldObjects(item, seen));
}

function camp(): ServerWorld {
  return createServerWorldWithoutHero(
    'camping',
    'reg-camp',
    'reg-seed',
    'reg-hero',
    NO_GEAR,
    testGame(),
  );
}

function silesia(): ServerWorld {
  return createServerWorldWithoutHero(
    'silesia',
    'reg-silesia',
    'reg-seed',
    'reg-hero',
    NO_GEAR,
    testGame(),
  );
}

describe('REQ-REG-01 one token registry per game state', () => {
  it.skip.each(JOURNEY_SCENARIOS.map(({ name, play }) => [name, play] as const))(
    'REQ-REG-01 %s: every loaded board shares the one registry and each placed id names one object',
    (_, play) => {
      const { table } = play();
      const game = testGame();
      const worlds = [...table.docs.values(), table.run.world];
      for (const world of worlds) game.load(world);
      const loaded = new Map(worlds.map((world) => [world.mapId, world]));
      expect(game.loaded().sort()).toEqual([...loaded.keys()].sort());
      const ids = new Set<string>();
      for (const world of loaded.values()) {
        expect(TokenRegistry.of(world.map)).toBe(game.tokens);
        expect(heldObjects(world.map)).toBe(false);
        for (const object of placed(world.map)) {
          ids.add(object.id);
          expect(game.tokenById(object.id)).toBe(object);
          expect(game.placedOn(object.id)).toBe(world.mapId);
        }
      }
      expect(ids.size).toBeGreaterThan(0);
      expect(game.tokens.size).toBe(ids.size);
    },
  );

  it.skip('REQ-REG-01 two game states never share a registry', () => {
    const first = testGame();
    const second = testGame();
    first.load(camp());
    second.load(camp());
    expect(first.tokens).not.toBe(second.tokens);
    expect(first.tokens.size).toBe(second.tokens.size);
  });

  it.skip('REQ-REG-01 loading a board adds its tokens, unloading takes them out', () => {
    const game = testGame();
    const home = camp();
    const field = silesia();
    game.load(home);
    const homeObjects = placed(home.map);
    const campOnly = game.tokens.size;
    expect(campOnly).toBe(homeObjects.length);
    game.load(field);
    expect(game.tokens.size).toBe(campOnly + placed(field.map).length);
    game.unload(home.mapId);
    expect(game.tokens.size).toBe(placed(field.map).length);
    expect(TokenRegistry.of(home.map)).toBeNull();
    for (const object of homeObjects) {
      expect(game.tokenById(object.id)).toBeNull();
      expect(game.tokens.holds(home.map, object.id)).toBe(true);
    }
  });

  it.skip('REQ-REG-01 a board loaded again replaces its earlier copy', () => {
    const game = testGame();
    const earlier = camp();
    const later = camp();
    game.load(earlier);
    game.load(later);
    expect(game.loaded()).toEqual([later.mapId]);
    expect(TokenRegistry.of(earlier.map)).not.toBe(game.tokens);
    for (const object of placed(later.map)) expect(game.tokenById(object.id)).toBe(object);
  });

  it.skip('REQ-REG-01 a second object with a placed id is refused with TOKEN_ID_TAKEN', () => {
    const game = testGame();
    const home = camp();
    game.load(home);
    const copy = camp();
    expect(() => game.load({ mapId: 'another-camp', map: copy.map })).toThrow(
      expect.objectContaining({ code: 'TOKEN_ID_TAKEN' }),
    );
    expect(game.loaded()).toEqual([home.mapId]);
    expect(TokenRegistry.of(copy.map)).not.toBe(game.tokens);
  });
});

describe('REQ-REG-02 a token moves between boards without a copy', () => {
  it.skip('REQ-REG-02 only the ids on both boards change; the registry keeps the same object', () => {
    const game = testGame();
    const from = silesia();
    const to = camp();
    game.load(from);
    game.load(to);
    const size = game.tokens.size;
    const source = from.map.tiles.find(
      (tile) => tokenOn(from.map, tile)?.hexobjectKey === HEXOBJECT_KEYS.TREE,
    )!;
    const target = to.map.tiles.find(
      (tile) => tokenIdOn(to.map, tile) === null && tokenIdOn(to.map, tile, 'COVERED') === null,
    )!;
    const token = tokenOn(from.map, source)!;
    const id = token.id;

    const moved = moveTokenBetweenBoards(
      { map: from.map, at: source.coordinates },
      { map: to.map, at: target.coordinates },
    );

    expect(moved).toBe(token);
    expect(token.id).toBe(id);
    expect(tokenIdOn(to.map, source)).toBeNull();
    expect(tokenIdOn(to.map, target)).toBe(id);
    expect(tokenOn(to.map, target)).toBe(token);
    expect(game.tokens.holds(from.map, id)).toBe(false);
    expect(game.tokens.holds(to.map, id)).toBe(true);
    expect(game.tokenById(id)).toBe(token);
    expect(game.placedOn(id)).toBe(to.mapId);
    expect(game.tokens.size).toBe(size);
    const ids = (world: ServerWorld) => tokensOnBoard(world.map).map((saved) => saved.id);
    expect(ids(to)).toContain(id);
    expect(ids(from)).not.toContain(id);
  });
});
