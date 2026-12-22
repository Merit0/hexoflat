import { describe, expect, it } from 'vitest';

import { NO_GEAR } from '../map/hero-fog-test-setup';
import type HexMapModel from '../map/models/hex-map-model';
import { TokenRegistry } from '../map/models/token-registry';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import type { GameBoards } from './game-boards';
import { moveTokenBetweenBoards, placeNewTestToken, testGame } from './game-boards-test-setup';
import { createServerWorldWithoutHero } from './hero-presence-test-setup';
import type { ServerWorld } from './server-world';
import { bottomTokenOn, tokenIdOn, tokenOn, tokensOnBoard } from './token-commands';

const placed = (map: HexMapModel) => tokensOnBoard(map);

function heldObjects(value: unknown, seen = new Set<unknown>()): boolean {
  if (typeof value !== 'object' || value === null || seen.has(value)) return false;
  if (value instanceof TokenRegistry) return false;
  seen.add(value);
  if ('hexobjectKey' in value) return true;
  const inner = value instanceof Map ? [...value.values()] : Object.values(value);
  return inner.some((item) => heldObjects(item, seen));
}

function board(locationKey: 'camping' | 'silesia', mapId: string, game: GameBoards): ServerWorld {
  const world = createServerWorldWithoutHero(
    locationKey,
    mapId,
    'reg-seed',
    'reg-hero',
    NO_GEAR,
    game,
  );
  const ground = world.map.cells.find((tile) => tile.terrain === 'ground')!;
  placeNewTestToken(world.map, ground, HEXOBJECT_KEYS.TREE);
  return world;
}

const camp = (game = testGame(), mapId = 'reg-camp') => board('camping', mapId, game);
const silesia = (game = testGame()) => board('silesia', 'reg-silesia', game);

describe('REQ-REG-01 one token registry per game state', () => {
  it('REQ-REG-01 every board of a game shares its registry and holds no token itself', () => {
    const game = testGame();

    const worlds = [camp(game), silesia(game)];

    expect(game.loaded()).toEqual(['reg-camp', 'reg-silesia']);
    for (const world of worlds) {
      const [token] = placed(world.map);
      expect(TokenRegistry.of(world.map)).toBe(game.tokens);
      expect(heldObjects(world.map)).toBe(false);
      expect(game.tokenById(token.id)).toBe(token);
      expect(game.placedOn(token.id)).toBe(world.mapId);
    }
  });

  it('REQ-REG-01 two game states never share a registry', () => {
    const first = testGame();
    const second = testGame();
    first.load(camp());
    second.load(camp());
    expect(first.tokens).not.toBe(second.tokens);
    expect(first.tokens.size).toBe(second.tokens.size);
  });

  it('REQ-REG-01 loading a board adds its tokens, unloading takes them out', () => {
    const game = testGame();
    const home = camp(game);
    const [homeToken] = placed(home.map);
    const field = silesia(game);
    expect(game.tokens.size).toBe(2);

    game.unload(home.mapId);

    expect(game.tokens.size).toBe(1);
    expect(placed(field.map)).toHaveLength(1);
    expect(TokenRegistry.of(home.map)).toBeNull();
    expect(game.tokenById(homeToken.id)).toBeNull();
  });

  it('REQ-REG-01 a board loaded again replaces its earlier copy', () => {
    const game = testGame();
    const earlier = camp();
    const later = camp();
    game.load(earlier);
    game.load(later);
    expect(game.loaded()).toEqual([later.mapId]);
    expect(TokenRegistry.of(earlier.map)).not.toBe(game.tokens);
    for (const object of placed(later.map)) expect(game.tokenById(object.id)).toBe(object);
  });

  it('REQ-REG-01 a second object with a placed id is refused with TOKEN_ID_TAKEN', () => {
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
  it('REQ-REG-02 only the ids on both boards change; the registry keeps the same object', () => {
    const game = testGame();
    const from = silesia(game);
    const to = camp(game);
    const size = game.tokens.size;
    const source = from.map.cells.find(
      (tile) => tokenOn(from.map, tile)?.hexobjectKey === HEXOBJECT_KEYS.TREE,
    )!;
    const target = to.map.cells.find((tile) => bottomTokenOn(to.map, tile) === null)!;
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
