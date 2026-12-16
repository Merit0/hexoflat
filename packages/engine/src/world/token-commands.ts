import type { THexobject } from '../abstraction/hexobject-abstraction';
import { BoardNotLoadedError, TokenRegistry, type TokenLayer } from '../map/models/token-registry';
import type HexMapModel from '../map/models/hex-map-model';
import type { HexTileModel } from '../map/models/hex-tile-model';
import { assertNever } from '../utils/assert-never';
import type { BoardCells } from '../boards/board-queries';
import { GameBoards } from './game-boards';
import type { TokenActor, TokenSpot } from './token-events';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { playTokenId } from '../boards/token-ids';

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

type TokenCellAt = Pick<HexTileModel, 'coordinates'>;

export type TokenPlacement =
  | { readonly kind: 'PLACED' }
  | { readonly kind: 'REFUSED'; readonly tokenKind: THexobject['groupType'] };

const PLACED: TokenPlacement = { kind: 'PLACED' };

export type NewTokenPlacement<T extends THexobject> =
  { readonly kind: 'PLACED'; readonly token: T } | Extract<TokenPlacement, { kind: 'REFUSED' }>;

function refusedOn(map: HexMapModel, token: THexobject): TokenPlacement | null {
  return GameBoards.ofBoard(map).enabledTokenKinds.has(token.groupType)
    ? null
    : { kind: 'REFUSED', tokenKind: token.groupType };
}

function registryOf(map: HexMapModel): TokenRegistry {
  const registry = TokenRegistry.of(map);
  if (!registry) throw new BoardNotLoadedError();
  return registry;
}

export function tokenIdOn(
  map: HexMapModel,
  tile: TokenCellAt,
  layer: TokenLayer = 'TOP',
): string | null {
  return registryOf(map).idAt(map, tile.coordinates, layer);
}

export function tokenAtHex(map: HexMapModel, at: IHexCoordinates): THexobject | null {
  return tokenOn(map, { coordinates: at });
}

export function tokenOnBoard(map: HexMapModel, id: string): THexobject | null {
  const registry = registryOf(map);
  return registry.holds(map, id) ? registry.get(id) : null;
}

export function tokenCellOf(map: HexMapModel, id: string): TokenCell | null {
  const place = registryOf(map).placeOf(id);
  if (!place || place.board !== map) return null;
  const tile = map.tileAt(place.at);
  return tile ? { tile, layer: place.layer } : null;
}

export function boardCellsWithTokens(map: HexMapModel): BoardCells<HexTileModel> {
  if (!TokenRegistry.of(map)) return { tiles: map.tiles };
  return {
    tiles: map.tiles,
    tokenAt: (cell, layer) => tokenOn(map, cell, layer),
  };
}

export function tokensOnBoard(map: HexMapModel, layer?: TokenLayer): THexobject[] {
  const registry = registryOf(map);
  return registry.idsOn(map, layer).map((id) => registry.get(id)!);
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
  map: HexMapModel,
  tile: TokenCellAt,
  layer: TokenLayer = 'TOP',
): THexobject | null {
  const registry = registryOf(map);
  const id = registry.idAt(map, tile.coordinates, layer);
  if (id === null) return null;
  const token = registry.get(id);
  if (!token)
    throw new TokenCommandError('TOKEN_MISSING', `token ${id} is not in the game registry`);
  return token;
}

export function coveredOrTopTokenOn(map: HexMapModel, tile: TokenCellAt): THexobject | null {
  return tokenOn(map, tile, 'COVERED') ?? tokenOn(map, tile, 'TOP');
}

function holdOn(
  map: HexMapModel,
  tile: TokenCellAt,
  layer: TokenLayer,
  token: THexobject | null,
): void {
  const registry = registryOf(map);
  const held = registry.idAt(map, tile.coordinates, layer);
  if (held !== null && held !== token?.id) registry.take(held);
  if (token) registry.put(token, { board: map, at: tile.coordinates, layer });
}

export function restoreToken(
  map: HexMapModel,
  tile: TokenCellAt,
  layer: TokenLayer,
  token: THexobject | null,
): TokenPlacement {
  const refused = token && refusedOn(map, token);
  if (refused) return refused;
  holdOn(map, tile, layer, token);
  return PLACED;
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
): TokenPlacement {
  onlyCroupier(actor, 'place');
  const refused = refusedOn(map, token);
  if (refused) return refused;
  const game = GameBoards.ofBoard(map);
  if (tokenIdOn(map, tile, layer) !== null)
    throw new TokenCommandError(
      'TOKEN_CELL_TAKEN',
      `${layer} of ${tile.tileId || 'the cell'} is taken`,
    );
  holdOn(map, tile, layer, token);
  game.tokenEvents.push({
    type: 'TOKEN_PLACED',
    payload: { ...base(game, actor, map, token.id), ...spotOf(tile, layer) },
  });
  return PLACED;
}

function nextTokenId(map: HexMapModel): string {
  const source = map.tokenIds;
  return source ? playTokenId(source.boardId, source.next) : map.mintTokenId();
}

export function placeNewToken<T extends THexobject>(
  map: HexMapModel,
  tile: HexTileModel,
  create: (id: string) => T,
): NewTokenPlacement<T> {
  const token = create(nextTokenId(map));
  const placement = placeToken('CROUPIER', map, tile, token);
  if (placement.kind === 'REFUSED') return placement;
  map.mintTokenId();
  return { kind: 'PLACED', token };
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
  holdOn(map, tile, layer, null);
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
  if (tokenIdOn(map, to.tile, to.layer) !== null)
    throw new TokenCommandError(
      'TOKEN_CELL_TAKEN',
      `${to.layer} of ${to.tile.tileId || 'the cell'} is taken`,
    );
  holdOn(map, from.tile, from.layer, null);
  holdOn(map, to.tile, to.layer, token);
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
  else {
    holdOn(map, tile, layer, null);
    holdOn(map, tile, layer, next);
  }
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
