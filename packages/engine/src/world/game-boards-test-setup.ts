import type { THexobject } from '../abstraction/hexobject-abstraction';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import HexMapModel from '../map/models/hex-map-model';
import { HexTileModel } from '../map/models/hex-tile-model';
import type { TokenRegistry } from '../map/models/token-registry';
import { coordinateKey } from '../utils/hex-utils';
import { GameBoards } from './game-boards';

export function testTokens(): TokenRegistry {
  return new GameBoards().tokens;
}

export function testCell(): HexTileModel {
  const tile = new HexTileModel();
  tile.joinStore(new HexMapModel(testTokens()).tokens);
  return tile;
}

function tileOf(map: HexMapModel, at: IHexCoordinates): HexTileModel {
  const tile = map.tiles.find(
    ({ coordinates }) => coordinateKey(coordinates) === coordinateKey(at),
  );
  if (!tile) throw new Error(`No cell ${coordinateKey(at)} on the board`);
  return tile;
}

export function moveTokenBetweenBoards(
  from: { map: HexMapModel; at: IHexCoordinates },
  to: { map: HexMapModel; at: IHexCoordinates },
): THexobject {
  const source = tileOf(from.map, from.at);
  const target = tileOf(to.map, to.at);
  const token = source.hexobject;
  if (!token) throw new Error(`No token on ${coordinateKey(from.at)}`);
  if (target.hexobject) throw new Error(`Cell ${coordinateKey(to.at)} is taken`);
  target.hexobject = token;
  source.hexobject = null;
  return token;
}
