import type { ContainerState } from '../containers';
import type { THexobject } from '../abstraction/hexobject-abstraction';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type HexMapModel from '../map/models/hex-map-model';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { coordinateKey } from '../utils/hex-utils';
import { tokenOn } from '../world/token-commands';
import { withToken } from '../tokens/token-entry';
import type { QuestGroundStack, SeekerBoard } from './quest-state';
import { croupierOf } from '../world/game-boards';

function cellOf(map: HexMapModel, hex: IHexCoordinates) {
  const tile = map.cells.find(
    ({ coordinates }) => coordinateKey(coordinates) === coordinateKey(hex),
  );
  if (!tile) throw new Error('SEEKER_TOKEN_CELL_MISSING');
  return tile;
}

export function removeSeekerToken(map: HexMapModel, hex: IHexCoordinates) {
  const token = tokenOn(map, cellOf(map, hex));
  if (token) croupierOf(map).removeToken(map, token.id);
}

export function emptySeekerChest(
  map: HexMapModel,
  hex: IHexCoordinates,
  container: ContainerState,
) {
  const tile = cellOf(map, hex);
  const token = tokenOn(map, tile);
  if (token?.hexobjectKey !== HEXOBJECT_KEYS.CHEST) throw new Error('SEEKER_CHEST_TOKEN_MISSING');
  croupierOf(map).changeTokenState(map, { ...token, container });
}

type GroundStack = QuestGroundStack;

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

export function seekerGround(board: SeekerBoard): GroundStack[] {
  const { tokenMap: map } = board;
  return lootStacks(
    map.cells.flatMap((tile) => {
      const token = tokenOn(map, tile);
      return token ? [{ token, at: tile.coordinates }] : [];
    }),
  );
}
