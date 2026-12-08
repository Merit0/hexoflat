import { Complexity } from '../enums/complexity';
import { HexObjectFactory } from '../factory/hex-object-factory';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import HexMapModel from '../map/models/hex-map-model';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { coordinateKey } from '../utils/hex-utils';
import { GameBoards } from './game-boards';
import { diffTiles, snapshotTiles } from './tile-diff';

export function tileOf(map: HexMapModel, at: IHexCoordinates) {
  const tile = map.tiles.find((t) => coordinateKey(t.coordinates) === coordinateKey(at));
  if (!tile) throw new Error(`no tile ${coordinateKey(at)}`);
  return tile;
}

export const MOVE_FROM = { columnIndex: 4, rowIndex: 1 };
export const MOVE_TO = { columnIndex: 1, rowIndex: 0 };

export function moveBoard(game: GameBoards): HexMapModel {
  const cells = [MOVE_TO, { columnIndex: 2, rowIndex: 0 }, MOVE_FROM];
  return HexMapModel.fromJSON(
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
  const server = moveBoard(new GameBoards());
  tileOf(server, MOVE_FROM).hexobject = HexObjectFactory.create('move:4:1', HEXOBJECT_KEYS.SWORD);
  const game = new GameBoards();
  const copy = HexMapModel.fromJSON(server.toJSON(), 0, { tokens: game.tokens });
  const before = snapshotTiles(server);
  tileOf(server, MOVE_TO).hexobject = tileOf(server, MOVE_FROM).hexobject;
  tileOf(server, MOVE_FROM).hexobject = null;
  return { server, copy, game, diffs: diffTiles(before, server) };
}
