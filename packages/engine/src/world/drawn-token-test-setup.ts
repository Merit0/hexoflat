import type { THexobject } from '../abstraction/hexobject-abstraction';
import { parseCoordinateKey } from '../utils/hex-utils';
import { HexObjectFactory } from '../factory/hex-object-factory';
import type { THexobjectKey } from '../registry/hexobjects-registry';
import type { TokenPlacement } from './croupier';
import type { DrawnTokenChange } from './drawn-token-changes';
import { croupierOf, GameBoards } from './game-boards';
import { productionGame } from './game-boards-test-setup';
import { createServerWorld, teleportHero } from './hero-presence-test-setup';
import { NO_GEAR } from './hero-sight-test-setup';
import type { SavedBoard } from './saved-board';
import { storedBoardOf } from './saved-board-test-setup';
import type { ServerWorld } from './server-world';
import { deserializeWorldDocument } from './static-board-document';
import { tokenCellOf, tokenOnBoard, tokensOnBoard } from './token-commands';
import { withTokensLaidOut, type DrawnTokenChoice } from './token-layout';

export const HERO = 'hero-1';
export const BOARD = 'silesia-map';
export const TREE = '5:5';
export const OTHER_TREE = '5:6';
export const BOULDER = '10:2';
export const CAVE = '10:3';
export const PORTAL = '9:5';
export const FREE = '7:4';
export const FAR_FREE = '4:8';
export const idAt = (cell: string) => `${BOARD}:${cell}`;
export function silesia(choice: DrawnTokenChoice = 'DRAWN'): ServerWorld {
  const world = createServerWorld('silesia', BOARD, 'seed', HERO, NO_GEAR, productionGame());
  teleportHero(world, parseCoordinateKey(FAR_FREE));
  return withTokensLaidOut(world, choice);
}

export function opened(
  saved: SavedBoard,
  { choice = 'DRAWN', warnings = [] }: { choice?: DrawnTokenChoice; warnings?: string[] } = {},
): ServerWorld {
  const world = deserializeWorldDocument(saved, {
    sight: NO_GEAR,
    game: productionGame(),
    warn: (text) => warnings.push(text),
  });
  return withTokensLaidOut(world, choice);
}

export const reload = (world: ServerWorld) => opened(storedBoardOf(world));
export const tokenAt = ({ map }: ServerWorld, cell: string) => tokenOnBoard(map, idAt(cell));
export const remove = ({ map }: ServerWorld, cell: string) =>
  croupierOf(map).removeToken(map, idAt(cell));

export function change({ map }: ServerWorld, cell: string, group: string, fields: object): void {
  const token = tokenOnBoard(map, idAt(cell))! as THexobject & Record<string, object>;
  croupierOf(map).changeTokenState(map, token.id, {
    ...token,
    [group]: { ...token[group], ...fields },
  });
}

export function setQuantity({ map }: ServerWorld, cell: string, quantity?: number): void {
  const token = tokenOnBoard(map, idAt(cell))!;
  croupierOf(map).changeTokenState(map, token.id, { ...token, quantity });
}

const stackAt = ({ map }: ServerWorld, cell: string) =>
  GameBoards.ofBoard(map).tokens.stackAt(map, parseCoordinateKey(cell));

export const kindsOn = (world: ServerWorld, cell: string) =>
  stackAt(world, cell).map(({ hexobjectKey }) => hexobjectKey);

export const idsAt = (world: ServerWorld, cell = TREE) => stackAt(world, cell).map(({ id }) => id);

export const contentsOf = (world: ServerWorld) =>
  tokensOnBoard(world.map)
    .map((token) => ({ token, at: tokenCellOf(world.map, token.id)!.coordinates }))
    .sort((a, b) => (a.token.id < b.token.id ? -1 : 1));

export const removal = (cell: string, hexobjectKey: string) =>
  ({ change: 'REMOVED', id: idAt(cell), hexobjectKey }) as DrawnTokenChange;

export const savedWith = (...drawnChanges: unknown[]): SavedBoard => ({
  ...storedBoardOf(silesia()),
  drawnChanges: drawnChanges as DrawnTokenChange[],
});

function assertPlaced({ kind }: Pick<TokenPlacement, 'kind'>): void {
  if (kind !== 'PLACED') throw new Error(`the token was not placed: ${kind}`);
}

export function put({ map }: ServerWorld, cell: string, kind: THexobjectKey, count = 1): void {
  for (let placed = 0; placed < count; placed += 1)
    assertPlaced(
      croupierOf(map).placeNewToken(map, parseCoordinateKey(cell), (id) =>
        HexObjectFactory.create(id, kind),
      ),
    );
}

export function move({ map }: ServerWorld, id: string, to: string): void {
  assertPlaced(croupierOf(map).moveToken(map, id, parseCoordinateKey(to)));
}

export function savedWithPlayed(kind: THexobjectKey, count = 1, cell = FREE): SavedBoard {
  const world = silesia();
  put(world, cell, kind, count);
  return storedBoardOf(world);
}

export const deferral = (cell: string, hexobjectKey: string) =>
  ({ ...removal(cell, hexobjectKey), change: 'DEFERRED' }) as DrawnTokenChange;
export const played = (...serials: number[]) => serials.map((serial) => `play:t${serial}`);
export const slots = (...indexes: number[]) =>
  indexes.map((index) => idAt(index ? `${FREE}#${index}` : FREE));
