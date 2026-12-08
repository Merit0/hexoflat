import { describe, expect, it } from 'vitest';
import { HexMapBuilder } from '../map/builders/hex-map-builder';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { fixtureTokenId } from '../boards/token-ids-test-setup';
import { BoardNotLoadedError } from '../map/models/board-token-store';
import { putTestToken, testGame } from './game-boards-test-setup';
import { TokenCommandError, tokenOn } from './token-commands';

function boardWithToken() {
  const game = testGame();
  const map = new HexMapBuilder(game).name('token-on').width(2).height(1).build();
  const [top, covered] = map.tiles;
  putTestToken(
    map,
    top,
    HexObjectFactory.create(
      fixtureTokenId(HEXOBJECT_KEYS.TREE, top.coordinates),
      HEXOBJECT_KEYS.TREE,
    ),
  );
  putTestToken(
    map,
    covered,
    HexObjectFactory.create(
      fixtureTokenId(HEXOBJECT_KEYS.CHEST, covered.coordinates),
      HEXOBJECT_KEYS.CHEST,
    ),
    'COVERED',
  );
  return { game, map, top, covered };
}

describe('REQ-TOK-02 tokenOn reads the token of a cell from the game registry', () => {
  it('REQ-TOK-02 returns the same instance as game.tokenById for both layers', () => {
    const { game, map, top, covered } = boardWithToken();
    expect(tokenOn(map, top)).toBe(game.tokenById(top.tokenId!));
    expect(tokenOn(map, covered, 'COVERED')).toBe(game.tokenById(covered.coveredTokenId!));
    expect(tokenOn(map, covered)).toBeNull();
    expect(tokenOn(map, top, 'COVERED')).toBeNull();
  });

  it('REQ-TOK-02 a cell id missing from the registry throws TOKEN_MISSING', () => {
    const { game, map, top } = boardWithToken();
    game.tokens.release(top.tokenId!);
    expect(() => tokenOn(map, top)).toThrow(TokenCommandError);
    expect(() => tokenOn(map, top)).toThrow(/^TOKEN_MISSING/);
  });

  it('REQ-TOK-02 a board without a loaded game throws BOARD_NOT_LOADED', () => {
    const { game, map, top } = boardWithToken();
    game.load({ mapId: 'token-on', map });
    game.unload('token-on');
    expect(() => tokenOn(map, top)).toThrow(BoardNotLoadedError);
  });
});
