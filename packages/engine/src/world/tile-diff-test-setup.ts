import { Complexity } from '../enums/complexity';
import { HexObjectFactory } from '../factory/hex-object-factory';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import HexMapModel from '../map/models/hex-map-model';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { coordinateKey } from '../utils/hex-utils';
import { GameBoards } from './game-boards';
import { diffTiles, snapshotTiles } from './tile-diff';
import { putTestToken, testGame } from './game-boards-test-setup';
import { tokenOn } from './token-commands';
import { boardFromJson } from './game-boards';

export function tileOf(map: HexMapModel, at: IHexCoordinates) {
  const tile = map.tiles.find((t) => coordinateKey(t.coordinates) === coordinateKey(at));
  if (!tile) throw new Error(`no tile ${coordinateKey(at)}`);
  return tile;
}

export const MOVE_FROM = { columnIndex: 4, rowIndex: 1 };
export const MOVE_TO = { columnIndex: 1, rowIndex: 0 };

export function moveBoard(game: GameBoards): HexMapModel {
  const cells = [MOVE_TO, { columnIndex: 2, rowIndex: 0 }, MOVE_FROM];
  return boardFromJson(
    {
      name: 'move',
      width: 5,
      height: 2,
      complexity: Complexity.NORMAL,
      config: [],
      tiles: cells.map((coordinates) => ({
        coordinates,
        isRevealed: true,
        imagePath: '',
        hexobject: null,
        resourceSpawner: null,
        pendingAction: null,
      })),
    },
    0,
    { tokens: game.tokens, tokenIds: { boardId: 'move', next: 1 } },
  );
}

export function moveScene() {
  const server = moveBoard(testGame());
  putTestToken(
    server,
    tileOf(server, MOVE_FROM),
    HexObjectFactory.create('move:4:1', HEXOBJECT_KEYS.SWORD),
  );
  const game = testGame();
  const copy = boardFromJson(server.toJSON(), 0, { tokens: game.tokens });
  const before = snapshotTiles(server);
  putTestToken(server, tileOf(server, MOVE_TO), tokenOn(server, tileOf(server, MOVE_FROM)));
  putTestToken(server, tileOf(server, MOVE_FROM), null);
  return { server, copy, game, diffs: diffTiles(before, server) };
}
