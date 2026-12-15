import type { THexobject } from '../abstraction/hexobject-abstraction';
import { BoardNotLoadedError, type TokenLayer } from '../map/models/board-token-store';
import type HexMapModel from '../map/models/hex-map-model';
import type { HexTileModel } from '../map/models/hex-tile-model';
import { assertNever } from '../utils/assert-never';
import { GameBoards } from './game-boards';
import type { TokenActor, TokenSpot } from './token-events';

export type TokenCommandCode =
  'TOKEN_ACTOR_REFUSED' | 'TOKEN_CELL_TAKEN' | 'TOKEN_MISSING' | 'TOKEN_ID_CHANGED';

export class TokenCommandError extends Error {
  constructor(
    readonly code: TokenCommandCode,
    message: string,
  ) {
    super(`${code}: ${message}`);
    this.name = 'TokenCommandError';
  }
}

export interface TokenCell {
  tile: HexTileModel;
  layer: TokenLayer;
}

export type TokenChange =
  | { kind: 'place'; token: THexobject; layer: TokenLayer }
  | { kind: 'remove'; layer: TokenLayer }
  | { kind: 'move'; from: TokenLayer; to: TokenLayer }
  | { kind: 'state'; token: THexobject; layer: TokenLayer };

type TokenCellIds = Pick<HexTileModel, 'tokenId' | 'coveredTokenId'> &
  Partial<Pick<HexTileModel, 'actorTokenId'>>;

function idOn(tile: TokenCellIds, layer: TokenLayer): string | null {
  switch (layer) {
    case 'TOP':
      return tile.tokenId;
    case 'COVERED':
      return tile.coveredTokenId;
    case 'ACTOR':
      return tile.actorTokenId ?? null;
    default:
      return assertNever(layer);
  }
}

const spotOf = (tile: HexTileModel, layer: TokenLayer): TokenSpot => ({
  at: { ...tile.coordinates },
  layer,
});

function base(game: GameBoards, actor: TokenActor, map: HexMapModel, tokenId: string) {
  return { actor, tokenId, boardId: game.boardIdOf(map) ?? map.tokenIds?.boardId ?? null };
}

function onlyCroupier(actor: TokenActor, verb: string): void {
  if (actor !== 'CROUPIER')
    throw new TokenCommandError('TOKEN_ACTOR_REFUSED', `only the croupier may ${verb} a token`);
}

function heldOn(map: HexMapModel, tile: HexTileModel, layer: TokenLayer): THexobject {
  const token = tokenOn(map, tile, layer);
  if (!token)
    throw new TokenCommandError(
      'TOKEN_MISSING',
      `no ${layer} token on ${tile.tileId || 'the cell'}`,
    );
  return token;
}

function changedFields(before: THexobject, after: THexobject): string[] {
  const fields = new Set([...Object.keys(before), ...Object.keys(after)]);
  const record = (token: THexobject) => token as unknown as Record<string, unknown>;
  return [...fields]
    .filter(
      (field) => JSON.stringify(record(before)[field]) !== JSON.stringify(record(after)[field]),
    )
    .sort();
}

export function tokenOn(
  map: Pick<HexMapModel, 'tokens'>,
  tile: TokenCellIds,
  layer: TokenLayer = 'TOP',
): THexobject | null {
  const id = idOn(tile, layer);
  if (id === null) return null;
  const { registry } = map.tokens;
  if (!registry) throw new BoardNotLoadedError();
  const token = registry.get(id);
  if (!token)
    throw new TokenCommandError('TOKEN_MISSING', `token ${id} is not in the game registry`);
  return token;
}

export function coveredOrTopTokenOn(map: HexMapModel, tile: TokenCellIds): THexobject | null {
  return tokenOn(map, tile, 'COVERED') ?? tokenOn(map, tile, 'TOP');
}

export function restoreToken(
  tile: HexTileModel,
  layer: TokenLayer,
  token: THexobject | null,
): void {
  tile.holdToken(layer, token);
}

export function restoreTokenState(live: THexobject, saved: THexobject): THexobject {
  const target = live as unknown as Record<string, unknown>;
  for (const key of Object.keys(target)) if (!(key in saved)) delete target[key];
  Object.assign(target, saved);
  return live;
}

export function placeToken(
  actor: TokenActor,
  map: HexMapModel,
  tile: HexTileModel,
  token: THexobject,
  layer: TokenLayer = 'TOP',
): void {
  onlyCroupier(actor, 'place');
  const game = GameBoards.ofBoard(map);
  if (idOn(tile, layer) !== null)
    throw new TokenCommandError(
      'TOKEN_CELL_TAKEN',
      `${layer} of ${tile.tileId || 'the cell'} is taken`,
    );
  tile.holdToken(layer, token);
  game.tokenEvents.push({
    type: 'TOKEN_PLACED',
    payload: { ...base(game, actor, map, token.id), ...spotOf(tile, layer) },
  });
}

export function removeToken(
  actor: TokenActor,
  map: HexMapModel,
  tile: HexTileModel,
  layer: TokenLayer = 'TOP',
): THexobject | null {
  onlyCroupier(actor, 'remove');
  const game = GameBoards.ofBoard(map);
  const token = tokenOn(map, tile, layer);
  if (!token) return null;
  tile.holdToken(layer, null);
  game.tokenEvents.push({
    type: 'TOKEN_REMOVED',
    payload: { ...base(game, actor, map, token.id), ...spotOf(tile, layer) },
  });
  return token;
}

export function moveToken(
  actor: TokenActor,
  map: HexMapModel,
  from: TokenCell,
  to: TokenCell,
): void {
  const game = GameBoards.ofBoard(map);
  const token = heldOn(map, from.tile, from.layer);
  if (idOn(to.tile, to.layer) !== null)
    throw new TokenCommandError(
      'TOKEN_CELL_TAKEN',
      `${to.layer} of ${to.tile.tileId || 'the cell'} is taken`,
    );
  to.tile.holdToken(to.layer, token);
  from.tile.holdToken(from.layer, null);
  game.tokenEvents.push({
    type: 'TOKEN_MOVED',
    payload: {
      ...base(game, actor, map, token.id),
      from: spotOf(from.tile, from.layer),
      to: spotOf(to.tile, to.layer),
    },
  });
}

export function changeTokenState(
  actor: TokenActor,
  map: HexMapModel,
  tile: HexTileModel,
  next: THexobject,
  layer: TokenLayer = 'TOP',
  preserveInstance = false,
): void {
  const game = GameBoards.ofBoard(map);
  const current = heldOn(map, tile, layer);
  if (next.id !== current.id)
    throw new TokenCommandError('TOKEN_ID_CHANGED', `${current.id} cannot become ${next.id}`);
  const changed = changedFields(current, next);
  if (!changed.length) return;
  if (preserveInstance) restoreTokenState(current, next);
  else tile.holdToken(layer, next);
  game.tokenEvents.push({
    type: 'TOKEN_STATE_CHANGED',
    payload: { ...base(game, actor, map, current.id), ...spotOf(tile, layer), changed },
  });
}

export function applyTokenChanges(
  actor: TokenActor,
  map: HexMapModel,
  tile: HexTileModel,
  changes: readonly TokenChange[],
): void {
  for (const change of changes) {
    switch (change.kind) {
      case 'place':
        placeToken(actor, map, tile, change.token, change.layer);
        break;
      case 'remove':
        removeToken(actor, map, tile, change.layer);
        break;
      case 'move':
        moveToken(actor, map, { tile, layer: change.from }, { tile, layer: change.to });
        break;
      case 'state':
        changeTokenState(actor, map, tile, change.token, change.layer);
        break;
      default:
        assertNever(change);
    }
  }
}
