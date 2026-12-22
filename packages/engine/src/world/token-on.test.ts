import { describe, expect, it } from 'vitest';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { fixtureTokenId } from '../boards/token-ids-test-setup';
import { BoardNotLoadedError } from '../map/models/token-registry';
import { coverTestToken, putTestToken, testBoard, testGame } from './game-boards-test-setup';
import { concealedTokenOn, tokenIdOn, tokenOn } from './token-commands';

function boardWithToken() {
  const game = testGame();
  const map = testBoard({ id: 'token-on', width: 2, height: 1 }, game);
  const [top, under] = map.cells;
  putTestToken(
    map,
    top,
    HexObjectFactory.create(
      fixtureTokenId(HEXOBJECT_KEYS.TREE, top.coordinates),
      HEXOBJECT_KEYS.TREE,
    ),
  );
  coverTestToken(
    map,
    under,
    HexObjectFactory.create(
      fixtureTokenId(HEXOBJECT_KEYS.CHEST, under.coordinates),
      HEXOBJECT_KEYS.CHEST,
    ),
  );
  return { game, map, top, under };
}

describe('REQ-TOK-02 tokenOn reads the token of a cell from the game registry', () => {
  it('REQ-TOK-02 returns the same instance as game.tokenById for a visible and a concealed token', () => {
    const { game, map, top, under } = boardWithToken();
    expect(tokenOn(map, top)).toBe(game.tokenById(tokenIdOn(map, top)!));
    expect(concealedTokenOn(map, under)).toBe(
      game.tokenById(fixtureTokenId(HEXOBJECT_KEYS.CHEST, under.coordinates)),
    );
    expect(tokenOn(map, under)).toBeNull();
    expect(concealedTokenOn(map, top)).toBeNull();
  });

  it('REQ-TOK-02 a board without a loaded game throws BOARD_NOT_LOADED', () => {
    const { game, map, top } = boardWithToken();
    game.load({ mapId: 'token-on', map });
    game.unload('token-on');
    expect(() => tokenOn(map, top)).toThrow(BoardNotLoadedError);
  });
});
