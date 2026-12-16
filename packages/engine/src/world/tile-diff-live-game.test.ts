import { describe, expect, it } from 'vitest';
import { HexObjectFactory } from '../factory/hex-object-factory';
import HexMapModel from '../map/models/hex-map-model';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { applyTileDiffs, diffTiles, snapshotTiles } from './tile-diff';
import { MOVE_FROM, MOVE_TO, moveBoard, moveScene, tileOf } from './tile-diff-test-setup';
import { putTestToken, testGame } from './game-boards-test-setup';
import { tokenOn } from './token-commands';
import { servedTop } from './served-tile-test-setup';

const SPARE = { columnIndex: 2, rowIndex: 0 };

function placedIds(map: HexMapModel): string[] {
  return map.tiles.flatMap((tile) =>
    [tokenOn(map, tile), tokenOn(map, tile, 'COVERED')].flatMap((token) =>
      token ? [token.id] : [],
    ),
  );
}

describe('REQ-REG-09 tile diffs keep token objects in the live game', () => {
  it.skip('REQ-REG-09 the same diff applied twice keeps the same token instance', () => {
    const { copy, game, diffs } = moveScene();
    applyTileDiffs(copy, diffs);
    const token = tokenOn(copy, tileOf(copy, MOVE_TO));
    applyTileDiffs(copy, diffs);
    expect(token).not.toBeNull();
    expect(tokenOn(copy, tileOf(copy, MOVE_TO))).toBe(token);
    expect(game.tokenById(token!.id)).toBe(token);
  });

  it.skip.each(['server', 'reversed'] as const)(
    'REQ-REG-09 a token moved 4:1 → 1:0 keeps its id and instance (%s tile order)',
    (order) => {
      const { server, copy, diffs } = moveScene();
      const token = tokenOn(copy, tileOf(copy, MOVE_FROM))!;
      applyTileDiffs(copy, order === 'server' ? diffs : [...diffs].reverse());
      expect(tokenOn(copy, tileOf(copy, MOVE_TO))).toBe(token);
      expect(tokenOn(copy, tileOf(copy, MOVE_FROM))).toBeNull();
      expect(token.id).toBe('move:4:1');
      expect(copy.toJSON()).toEqual(server.toJSON());
    },
  );

  it.skip('REQ-REG-09 a changed state of a kept id updates the live instance', () => {
    const { server, copy } = moveScene();
    const token = tokenOn(copy, tileOf(copy, MOVE_FROM))!;
    const before = snapshotTiles(server);
    tokenOn(server, tileOf(server, MOVE_TO))!.quantity = 3;
    applyTileDiffs(copy, diffTiles(before, server));
    expect(tokenOn(copy, tileOf(copy, MOVE_FROM))).toBe(token);
    expect(token.quantity).toBe(3);
  });

  it.skip('REQ-REG-09 tokenById returns only live-game objects after a diff', () => {
    const { server, copy, game, diffs } = moveScene();
    const before = snapshotTiles(server);
    putTestToken(
      server,
      tileOf(server, SPARE),
      HexObjectFactory.create('move:t1', HEXOBJECT_KEYS.SWORD),
    );
    const all = [...diffs, ...diffTiles(before, server)];
    applyTileDiffs(copy, all);
    expect(placedIds(copy).sort()).toEqual(['move:4:1', 'move:t1']);
    expect(game.tokens.ids().sort()).toEqual(['move:4:1', 'move:t1']);
    for (const tile of copy.tiles) {
      const hexobject = tokenOn(copy, tile);
      if (!hexobject) continue;
      expect(game.tokenById(hexobject.id)).toBe(hexobject);
      for (const { tile: saved } of all) expect(servedTop(saved)).not.toBe(hexobject);
    }
  });

  it.skip('REQ-REG-09 an id placed on another loaded board is refused with TOKEN_ID_TAKEN', () => {
    const { copy, game } = moveScene();
    game.load({ mapId: 'move', map: copy });
    const other = moveBoard(game);
    putTestToken(
      other,
      tileOf(other, SPARE),
      HexObjectFactory.create('other:2:0', HEXOBJECT_KEYS.SWORD),
    );
    game.load({ mapId: 'other', map: other });
    const server = moveBoard(testGame());
    const before = snapshotTiles(server);
    putTestToken(
      server,
      tileOf(server, MOVE_TO),
      HexObjectFactory.create('other:2:0', HEXOBJECT_KEYS.SWORD),
    );
    const json = copy.toJSON();
    expect(() => applyTileDiffs(copy, diffTiles(before, server))).toThrow(
      expect.objectContaining({ code: 'TOKEN_ID_TAKEN' }),
    );
    expect(copy.toJSON()).toEqual(json);
    expect(game.placedOn('other:2:0')).toBe('other');
  });
});
