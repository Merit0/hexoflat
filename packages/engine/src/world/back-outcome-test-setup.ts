import type { TBackOutcome, TokenFace } from '../abstraction/hexobject-abstraction';
import { HexObjectFactory } from '../factory/hex-object-factory';
import type { THexobjectKey } from '../registry/hexobjects-registry';
import { parseCoordinateKey } from '../utils/hex-utils';
import { outcomeOf } from './back-outcome';
import { FREE, put, silesia, TREE } from './drawn-token-test-setup';
import { exploreCells } from './exploration-test-setup';
import { croupierOf, GameBoards } from './game-boards';
import type { ServerWorld } from './server-world';
import { tokenOnBoard } from './token-commands';
import { flipToken } from './token-flip';

export const token = (kind: string, id = 'one') =>
  HexObjectFactory.create(id, kind as THexobjectKey);
export const flip = ({ map, worldSeed }: ServerWorld, id: string) => flipToken(map, id, worldSeed);
export const sidesOf = ({ map }: ServerWorld, id: string) => tokenOnBoard(map, id)?.twoSided;
export const outcomeIn = (world: ServerWorld, id: string) =>
  outcomeOf(tokenOnBoard(world.map, id)!, world.worldSeed);
export const outcomesIn = (world: ServerWorld, ids: readonly string[]) =>
  ids.map((id) => outcomeIn(world, id));

export function withStack(kind: THexobjectKey, count = 1): ServerWorld {
  const world = silesia();
  put(world, FREE, kind, count);
  exploreCells(world.map, parseCoordinateKey(FREE), parseCoordinateKey(TREE));
  return world;
}

export const stateOf = ({ map }: ServerWorld) => {
  const game = GameBoards.ofBoard(map);
  return structuredClone({
    stacks: [...game.tokens.stacksOn(map)],
    events: game.tokenEvents.peek(),
  });
};

export function writeOutcome(
  { map }: Pick<ServerWorld, 'map'>,
  id: string,
  outcome: TBackOutcome,
  activeFace: TokenFace = 'FRONT',
): void {
  const token = tokenOnBoard(map, id)!;
  croupierOf(map).changeTokenState(map, id, { ...token, twoSided: { activeFace, outcome } });
}
