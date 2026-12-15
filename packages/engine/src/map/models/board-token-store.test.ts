import { describe, expect, it } from 'vitest';
import { boardDocumentOf, boardDocumentSchema, boardJsonOf } from '../../boards/board-document';
import { HexObjectFactory } from '../../factory/hex-object-factory';
import { HEXOBJECT_KEYS } from '../../registry/hexobjects-registry';
import { coordinateKey } from '../../utils/hex-utils';
import { inside } from '../../world/delve-world-test-setup';
import { createServerWorld } from '../../world/hero-presence-test-setup';
import type { ServerWorld } from '../../world/server-world';
import { NO_GEAR } from '../hero-fog-test-setup';
import { HexTileBuilder } from '../builders/hex-tile-builder';
import HexMapModel from './hex-map-model';
import type { HexTileModel } from './hex-tile-model';
import { putTestToken, testBoard, testGame, testTokens } from '../../world/game-boards-test-setup';
import { tokenOn } from '../../world/token-commands';

const WORLDS: [string, () => ServerWorld][] = [
  [
    'silesia',
    () => createServerWorld('silesia', 'ts-silesia', 'ts-seed', 'ts-hero', NO_GEAR, testGame()),
  ],
  [
    'camping',
    () => createServerWorld('camping', 'ts-camp', 'ts-seed', 'ts-hero', NO_GEAR, testGame()),
  ],
  ['cave', () => createServerWorld('cave', 'ts-cave', 'ts-seed', 'ts-hero', NO_GEAR, testGame())],
  ['delve level', () => inside().run.world],
];

const isTokenObject = (value: unknown) =>
  typeof value === 'object' && value !== null && 'hexobjectKey' in value;

function boardOf(cells: number): { map: HexMapModel; tiles: HexTileModel[] } {
  const tiles = Array.from({ length: cells }, (_, columnIndex) =>
    new HexTileBuilder().coordinates({ columnIndex, rowIndex: 0 }).build(),
  );
  const map = new HexMapModel(testTokens());
  map.tiles = tiles;
  return { map, tiles };
}

const tree = (id: string) => HexObjectFactory.create(id, HEXOBJECT_KEYS.TREE);

describe('REQ-TS-01 a cell holds only token ids; the board store holds ids of the registry tokens', () => {
  it.each(WORLDS)('%s: every cell names its tokens by id and the store holds them', (_, build) => {
    const { map } = build();
    let top = 0;
    let covered = 0;
    for (const tile of map.tiles) {
      expect(Object.values(tile).some(isTokenObject)).toBe(false);
      expect(tile.tokenId).toBe(tokenOn(map, tile)?.id ?? null);
      expect(tile.coveredTokenId).toBe(tokenOn(map, tile, 'COVERED')?.id ?? null);
      if (tile.tokenId) {
        top += 1;
        expect(map.tokens.get(tile.tokenId, 'TOP')).toBe(tokenOn(map, tile));
        expect(map.tokenById(tile.tokenId)).toBe(tokenOn(map, tile));
        expect(map.tokenAt(tile.coordinates)).toBe(tokenOn(map, tile));
      }
      if (tile.coveredTokenId) {
        covered += 1;
        expect(map.tokens.get(tile.coveredTokenId, 'COVERED')).toBe(tokenOn(map, tile, 'COVERED'));
        expect(map.coveredTokenAt(tile.coordinates)).toBe(tokenOn(map, tile, 'COVERED'));
      }
    }
    expect(top).toBeGreaterThan(0);
    expect(map.tokens.ids('TOP')).toHaveLength(top);
    expect(map.tokens.ids('COVERED')).toHaveLength(covered);
  });

  it('a token moved through the croupier stays one object in the store', () => {
    const { map, tiles } = boardOf(2);
    const token = tree('b:t1');
    putTestToken(map, tiles[0], token);
    putTestToken(map, tiles[1], tokenOn(map, tiles[0]));
    putTestToken(map, tiles[0], null);
    expect(tokenOn(map, tiles[1])).toBe(token);
    expect(map.tokens.ids('TOP')).toEqual(['b:t1']);
    putTestToken(map, tiles[1], null);
    expect(map.tokens.ids('TOP')).toEqual([]);
    expect(map.tokenById('b:t1')).toBeNull();
  });

  it('a second token with a taken id is refused with TOKEN_ID_TAKEN', () => {
    const { map, tiles } = boardOf(2);
    putTestToken(map, tiles[0], tree('b:t1'));
    expect(() => {
      putTestToken(map, tiles[1], tree('b:t1'));
    }).toThrow(expect.objectContaining({ code: 'TOKEN_ID_TAKEN' }));
    expect(map.tokens.ids('TOP')).toEqual(['b:t1']);
  });

  it('REQ-REG-03 a covered token with the id of the token on top is refused', () => {
    const { map, tiles } = boardOf(1);
    const cover = tree('b:0:0');
    putTestToken(map, tiles[0], cover);
    expect(() => {
      putTestToken(map, tiles[0], HexObjectFactory.create('b:0:0', HEXOBJECT_KEYS.ROCK), 'COVERED');
    }).toThrow(expect.objectContaining({ code: 'TOKEN_ID_TAKEN' }));
    const hidden = HexObjectFactory.create('b:0:0:covered', HEXOBJECT_KEYS.ROCK);
    putTestToken(map, tiles[0], hidden, 'COVERED');
    expect(map.tokens.get('b:0:0', 'TOP')).toBe(cover);
    expect(map.tokens.get('b:0:0:covered', 'COVERED')).toBe(hidden);
    expect(map.tokens.get('b:0:0', 'COVERED')).toBeNull();
    expect(tiles[0].movementBlocked).toBe(true);
  });

  it('a renamed token is indexed by its new id once its cell is set again', () => {
    const { map, tiles } = boardOf(1);
    const token = tree('0:0:tree');
    putTestToken(map, tiles[0], token);
    token.id = 'b:0:0';
    putTestToken(map, tiles[0], token);
    expect(map.tokens.ids('TOP')).toEqual(['b:0:0']);
    expect(tiles[0].tokenId).toBe('b:0:0');
  });

  it('tiles given to a board move their tokens into its store', () => {
    const { map: from, tiles } = boardOf(1);
    putTestToken(from, tiles[0], tree('b:t1'));
    const map = new HexMapModel(testTokens());
    map.tiles = [tiles[0]];
    expect(map.tokenById('b:t1')).toBe(tokenOn(map, tiles[0]));
    expect(from.tokens.holds('b:t1')).toBe(false);
  });

  it('a cell outside any board refuses a token with BOARD_NOT_LOADED', () => {
    const loose = new HexTileBuilder().coordinates({ columnIndex: 0, rowIndex: 0 }).build();
    expect(loose.tokenId).toBeNull();
    expect(() => {
      putTestToken(testBoard(), loose, tree('b:t1'));
    }).toThrow(expect.objectContaining({ code: 'BOARD_NOT_LOADED' }));
  });

  it.each(WORLDS)('%s: the saved board document reads back to the same board', (_, build) => {
    const { map } = build();
    const json = map.toJSON();
    const document = boardDocumentSchema.parse(JSON.parse(JSON.stringify(boardDocumentOf(json))));
    const loaded = HexMapModel.fromJSON(boardJsonOf(document), 0, {
      tokens: testTokens(),
      keepUseActions: true,
    });
    const before = HexMapModel.fromJSON(json, 0, { tokens: testTokens(), keepUseActions: true });
    expect(JSON.stringify(loaded.toJSON())).toBe(JSON.stringify(before.toJSON()));
    expect(document.tokens.map(({ id }) => id)).toEqual(
      json.tiles.flatMap((tile) =>
        [tile.hexobject, tile.hiddenObject].flatMap((object) => (object ? [object.id] : [])),
      ),
    );
  });
});

describe('REQ-TS-02 a toJSON snapshot is not changed by later board changes', () => {
  it.each(WORLDS)('%s: tokens, cells and config of a snapshot stay as taken', (_, build) => {
    const { map } = build();
    const snapshot = map.toJSON();
    const frozen = JSON.stringify(snapshot);
    const tokenTile = map.tiles.find((tile) => tokenOn(map, tile))!;
    const token = tokenOn(map, tokenTile)!;
    token.quantity = (token.quantity ?? 0) + 7;
    (token as { hexobjectKey: string }).hexobjectKey = 'changed';
    tokenTile.coordinates.columnIndex += 1000;
    putTestToken(map, tokenTile, null);
    for (const tile of map.tiles) {
      tile.isRevealed = !tile.isRevealed;
      if (tile.resourceSpawner) tile.resourceSpawner.enabled = !tile.resourceSpawner.enabled;
      if (tile.secretPathNumber) tile.secretPathNumber.value += 1;
    }
    map.config.forEach((placement) => placement.coordinates.push({ columnIndex: 0, rowIndex: 0 }));
    expect(JSON.stringify(snapshot)).toBe(frozen);
    expect(
      snapshot.tiles.some(
        (tile) => coordinateKey(tile.coordinates) === coordinateKey(tokenTile.coordinates),
      ),
    ).toBe(false);
  });
});
