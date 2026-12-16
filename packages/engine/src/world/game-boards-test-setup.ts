import { EHexobjectGroup, type THexobject } from '../abstraction/hexobject-abstraction';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type { TokenLayer } from '../map/models/token-registry';
import HexMapModel from '../map/models/hex-map-model';
import { HexTileModel } from '../map/models/hex-tile-model';
import type { TokenRegistry } from '../map/models/token-registry';
import { coordinateKey } from '../utils/hex-utils';
import { GameBoards } from './game-boards';
import { placeToken, removeToken, tokenIdOn, tokenOn } from './token-commands';

export const ALL_TOKEN_KINDS: ReadonlySet<EHexobjectGroup> = new Set(
  Object.values(EHexobjectGroup),
);

export function testGame(kinds: ReadonlySet<EHexobjectGroup> = ALL_TOKEN_KINDS): GameBoards {
  return new GameBoards(kinds);
}

export function productionGame(): GameBoards {
  return new GameBoards();
}

export function testTokens(): TokenRegistry {
  return testGame().tokens;
}

export function putTestToken(
  map: HexMapModel,
  tile: HexTileModel,
  token: THexobject | null,
  layer: TokenLayer = 'TOP',
): void {
  removeToken('CROUPIER', map, tile, layer);
  if (token) placeToken('CROUPIER', map, tile, token, layer);
}

export function testBoard(): HexMapModel {
  return testTokens().adopt(new HexMapModel());
}

export function testCell(): HexTileModel {
  return new HexTileModel();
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
  const token = tokenOn(from.map, source);
  if (!token) throw new Error(`No token on ${coordinateKey(from.at)}`);
  if (tokenIdOn(to.map, target) !== null) throw new Error(`Cell ${coordinateKey(to.at)} is taken`);
  putTestToken(to.map, target, token);
  putTestToken(from.map, source, null);
  return token;
}
