import type { ContainerState } from '../containers';
import type { THexobject } from '../abstraction/hexobject-abstraction';
import { objectOfDocumentToken, type BoardDocument } from '../boards/board-document';
import { HexObjectFactory } from '../factory/hex-object-factory';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type HexMapModel from '../map/models/hex-map-model';
import { HEXOBJECT_KEYS, type THexobjectKey } from '../registry/hexobjects-registry';
import { coordinateKey } from '../utils/hex-utils';
import { changeTokenState, placeToken, removeToken, tokenOn } from '../world/token-commands';
import { withToken } from '../tokens/token-entry';
import type { QuestCollect, SeekerBoard } from './quest-state';

function cellOf(map: HexMapModel, hex: IHexCoordinates) {
  const tile = map.tiles.find(
    ({ coordinates }) => coordinateKey(coordinates) === coordinateKey(hex),
  );
  if (!tile) throw new Error('SEEKER_TOKEN_CELL_MISSING');
  return tile;
}

export function placeSeekerChest(
  map: HexMapModel,
  hex: IHexCoordinates,
  container?: ContainerState,
) {
  const id = map.mintTokenId();
  const token = HexObjectFactory.create(
    id,
    HEXOBJECT_KEYS.CHEST,
    container ? { container: { ...container, id } } : undefined,
  );
  placeToken('CROUPIER', map, cellOf(map, hex), token);
}

export function removeSeekerToken(map: HexMapModel, hex: IHexCoordinates) {
  removeToken('CROUPIER', map, cellOf(map, hex));
}

export function emptySeekerChest(
  map: HexMapModel,
  hex: IHexCoordinates,
  container: ContainerState,
) {
  const tile = cellOf(map, hex);
  const token = tokenOn(map, tile);
  if (token?.hexobjectKey !== HEXOBJECT_KEYS.CHEST) throw new Error('SEEKER_CHEST_TOKEN_MISSING');
  changeTokenState('PLAYER', map, tile, { ...token, container }, 'TOP', true);
}

type GroundStack = QuestCollect['ground'][number];

export function placeSeekerLoot(map: HexMapModel, stack: GroundStack & { itemKey: THexobjectKey }) {
  placeToken(
    'CROUPIER',
    map,
    cellOf(map, stack.hex),
    HexObjectFactory.create(
      map.mintTokenId(),
      stack.itemKey,
      withToken({ quantity: stack.amount }, stack.token),
    ),
  );
}

type Placement = { token: THexobject; at: IHexCoordinates };

function playSerial(id: string): number {
  return Number(id.slice(id.lastIndexOf(':t') + 2));
}

function lootStacks(placed: Placement[]): GroundStack[] {
  return placed
    .filter(({ token }) => token.quantity !== undefined)
    .sort((a, b) => playSerial(a.token.id) - playSerial(b.token.id))
    .map(({ token, at }) =>
      withToken(
        { hex: { ...at }, itemKey: token.hexobjectKey, amount: token.quantity! },
        token.token,
      ),
    );
}

export function seekerGround(board: SeekerBoard, collect: QuestCollect): GroundStack[] {
  const { tokenMap: map } = board;
  return map
    ? lootStacks(
        map.tiles.flatMap((tile) => {
          const token = tokenOn(map, tile);
          return token ? [{ token, at: tile.coordinates }] : [];
        }),
      )
    : collect.ground;
}

export function savedSeekerGround(board: BoardDocument): GroundStack[] {
  return lootStacks(
    board.tokens.map((token) => ({ token: objectOfDocumentToken(token), at: token.at })),
  );
}
