import { EHexobjectGroup, type THexobject } from '../abstraction/hexobject-abstraction';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { CONTENT } from '../content/content-map';
import type { THexobjectKey } from '../registry/hexobjects-registry';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import HexMapModel, { type BoardSpec } from '../map/models/hex-map-model';
import { HexTileModel, type CellGeometry } from '../map/models/hex-tile-model';
import type { TokenRegistry } from './token-registry';
import { coordinateKey } from '../utils/hex-utils';
import { ENABLED_TOKEN_KINDS } from './enabled-token-kinds';
import { GameBoards, croupierOf } from './game-boards';
import type { TokenPlacement } from './croupier';
import { concealedTokenOn, tokenIdOn, tokenOn } from './token-commands';

export const ALL_TOKEN_KINDS: ReadonlySet<EHexobjectGroup> = new Set(
  Object.values(EHexobjectGroup),
);

export function testGameOfKinds(...kinds: THexobjectKey[]): GameBoards {
  return new GameBoards(new Set(kinds));
}

export function testGame(groups: ReadonlySet<EHexobjectGroup> = ALL_TOKEN_KINDS): GameBoards {
  const kinds = Object.values(CONTENT).filter(({ groupType }) => groups.has(groupType));
  return testGameOfKinds(...kinds.map(({ hexobjectKey }) => hexobjectKey));
}

export function productionGame(): GameBoards {
  return new GameBoards(ENABLED_TOKEN_KINDS);
}

export function testTokens(): TokenRegistry {
  return testGame().tokens;
}

export function putTestToken(map: HexMapModel, tile: HexTileModel, token: THexobject | null): void {
  const held = tokenIdOn(map, tile);
  if (held !== null) croupierOf(map).removeToken(map, held);
  if (token) placed(croupierOf(map).placeToken(map, tile.coordinates, token), token.hexobjectKey);
}

export function coverTestToken(map: HexMapModel, tile: HexTileModel, token: THexobject): void {
  const held = concealedTokenOn(map, tile);
  if (held) croupierOf(map).removeToken(map, held.id);
  const top = tokenOn(map, tile);
  if (top) croupierOf(map).removeToken(map, top.id);
  token.concealed = true;
  placed(croupierOf(map).placeToken(map, tile.coordinates, token), token.hexobjectKey);
  if (top) placed(croupierOf(map).placeToken(map, tile.coordinates, top), top.hexobjectKey);
}

export function inTestGame<T extends { map: HexMapModel }>(board: T): T {
  testTokens().adopt(board.map);
  return board;
}

function placed(result: TokenPlacement, key: string): void {
  if (result.kind === 'REFUSED') throw new Error(`TEST_TOKEN_PLACEMENT_REFUSED: ${key}`);
}

export function placeNewTestToken(
  map: HexMapModel,
  tile: HexTileModel,
  key: THexobjectKey,
  overrides?: Record<string, unknown>,
): THexobject {
  const result = croupierOf(map).placeNewToken(map, tile.coordinates, (id) =>
    HexObjectFactory.create(id, key, overrides),
  );
  if (result.kind === 'REFUSED') throw new Error(`TEST_TOKEN_PLACEMENT_REFUSED: ${key}`);
  return result.token;
}

type TestBoard = Partial<BoardSpec> & {
  readonly width?: number;
  readonly height?: number;
  readonly drawn?: readonly CellGeometry[];
};

function testCells(width: number, height: number, drawn: readonly CellGeometry[]): HexTileModel[] {
  const drawnAt = new Map(drawn.map((cell) => [coordinateKey(cell.coordinates), cell]));
  return Array.from({ length: width * height }, (_, index) => {
    const coordinates = { columnIndex: index % width, rowIndex: Math.floor(index / width) };
    return new HexTileModel(drawnAt.get(coordinateKey(coordinates)) ?? { coordinates });
  });
}

export function testBoard(spec: TestBoard = {}, game: GameBoards = testGame()): HexMapModel {
  const { id = 'test-board', mapId = id, width = 0, height = 0, drawn = [] } = spec;
  const cells = spec.cells ?? testCells(width, height, drawn);
  return game.tokens.adopt(new HexMapModel({ id, mapId, cells }));
}

export function testCell(
  coordinates: IHexCoordinates = { columnIndex: 0, rowIndex: 0 },
): HexTileModel {
  return new HexTileModel({ coordinates });
}

function tileOf(map: HexMapModel, at: IHexCoordinates): HexTileModel {
  const tile = map.cells.find(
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
  putTestToken(from.map, source, null);
  putTestToken(to.map, target, token);
  return token;
}
