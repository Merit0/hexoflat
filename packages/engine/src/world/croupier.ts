import { EHexobjectGroup, type THexobject } from '../abstraction/hexobject-abstraction';
import { HexObjectFactory } from '../factory/hex-object-factory';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type HexMapModel from '../map/models/hex-map-model';
import { HEXOBJECT_KEYS, type THexobjectKey } from '../registry/hexobjects-registry';
import { actorMayStandOn } from './actor-stand';
import { BoardNotLoadedError, TokenRegistry } from './token-registry';
import type { TokenEventSink } from './token-events';

export type TokenRefusal =
  | { readonly kind: 'REFUSED'; readonly code: 'TOKEN_CELL_TAKEN' | 'TOKEN_ID_TAKEN' }
  | { readonly kind: 'REFUSED'; readonly tokenKind: THexobjectKey };
export type TokenPlacement = { readonly kind: 'PLACED' } | TokenRefusal;
export type NewTokenPlacement<T extends THexobject> =
  { readonly kind: 'PLACED'; readonly token: T } | TokenRefusal;

const PLACED: TokenPlacement = { kind: 'PLACED' };

export class TokenMissingError extends Error {
  override readonly name = 'TokenMissingError';
  readonly code = 'TOKEN_MISSING';

  constructor(readonly tokenId: string) {
    super(`TOKEN_MISSING: no token ${tokenId} on the board`);
  }
}

class CroupierRegistry extends TokenRegistry {
  override put(...args: Parameters<TokenRegistry['put']>): void {
    super.put(...args);
  }

  override take(id: string): void {
    super.take(id);
  }

  override release(board: HexMapModel): void {
    super.release(board);
  }

  override handOver(board: HexMapModel, target: TokenRegistry): void {
    super.handOver(board, target);
  }
}

function registryOf(board: HexMapModel): CroupierRegistry {
  const registry = TokenRegistry.required(board);
  if (!(registry instanceof CroupierRegistry)) throw new BoardNotLoadedError();
  return registry;
}

function heldOn(board: HexMapModel, id: string): { token: THexobject; at: IHexCoordinates } {
  const registry = registryOf(board);
  const place = registry.placeOf(id);
  const token = registry.get(id);
  if (!token || place?.board !== board) throw new TokenMissingError(id);
  return { token, at: place.at };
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

function writeState(live: THexobject, next: THexobject): void {
  const target = live as unknown as Record<string, unknown>;
  for (const key of Object.keys(target)) if (!(key in next)) delete target[key];
  Object.assign(target, next);
}

function shareCell(held: THexobject, arriving: THexobject): boolean {
  if (held.concealed) return true;
  const heldIsHero = held.groupType === EHexobjectGroup.HERO;
  if (heldIsHero === (arriving.groupType === EHexobjectGroup.HERO)) return false;
  return actorMayStandOn(heldIsHero ? arriving : held, 'PLAYER');
}

export function mayLieOn(
  registry: TokenRegistry,
  board: HexMapModel,
  at: IHexCoordinates,
  token: THexobject,
): boolean {
  return registry
    .stackAt(board, at)
    .filter(({ id }) => id !== token.id)
    .every((held) => shareCell(held, token));
}

export class Croupier {
  private nextSerial = 1;

  constructor(
    private readonly enabledTokenKinds: ReadonlySet<THexobjectKey>,
    private readonly events: TokenEventSink,
  ) {}

  get nextTokenSerial(): number {
    return this.nextSerial;
  }

  restoreTokenSerial(next: number): void {
    this.nextSerial = Math.max(this.nextSerial, next);
  }

  openRegistry(): TokenRegistry {
    return new CroupierRegistry();
  }

  loadBoard(board: HexMapModel, into: TokenRegistry): void {
    const held = registryOf(board);
    if (held !== into) held.handOver(board, into);
  }

  clearBoard(board: HexMapModel): void {
    registryOf(board).release(board);
  }

  placeNewToken<T extends THexobject>(
    board: HexMapModel,
    at: IHexCoordinates,
    create: (id: string) => T,
  ): NewTokenPlacement<T> {
    const token = create(`play:t${this.nextSerial}`);
    const placement = this.placeToken(board, at, token);
    if (placement.kind === 'REFUSED') return placement;
    this.nextSerial += 1;
    return { kind: 'PLACED', token };
  }

  placeHero(board: HexMapModel, at: IHexCoordinates, heroId: string): TokenPlacement {
    return this.placeToken(board, at, HexObjectFactory.create(heroId, HEXOBJECT_KEYS.HERO));
  }

  placeToken(board: HexMapModel, at: IHexCoordinates, token: THexobject): TokenPlacement {
    const placement = this.restoreToken(board, at, token);
    if (placement.kind === 'PLACED')
      this.events.push({
        type: 'TOKEN_PLACED',
        payload: { tokenId: token.id, boardId: board.id, at: { ...at } },
      });
    return placement;
  }

  restoreToken(board: HexMapModel, at: IHexCoordinates, token: THexobject): TokenPlacement {
    if (!this.enabledTokenKinds.has(token.hexobjectKey))
      return { kind: 'REFUSED', tokenKind: token.hexobjectKey };
    if (registryOf(board).get(token.id)) return { kind: 'REFUSED', code: 'TOKEN_ID_TAKEN' };
    return this.putOn(board, at, token);
  }

  removeToken(board: HexMapModel, id: string): THexobject {
    const { token, at } = heldOn(board, id);
    registryOf(board).take(id);
    this.events.push({ type: 'TOKEN_REMOVED', payload: { tokenId: id, boardId: board.id, at } });
    return token;
  }

  moveToken(board: HexMapModel, id: string, to: IHexCoordinates): TokenPlacement {
    const { token, at } = heldOn(board, id);
    const placement = this.putOn(board, to, token);
    if (placement.kind === 'PLACED')
      this.events.push({
        type: 'TOKEN_MOVED',
        payload: { tokenId: id, boardId: board.id, from: at, to: { ...to } },
      });
    return placement;
  }

  changeTokenState(board: HexMapModel, next: THexobject): void {
    const { token, at } = heldOn(board, next.id);
    const changed = changedFields(token, next);
    if (!changed.length) return;
    writeState(token, next);
    this.events.push({
      type: 'TOKEN_STATE_CHANGED',
      payload: { tokenId: next.id, boardId: board.id, at, changed },
    });
  }

  private putOn(board: HexMapModel, at: IHexCoordinates, token: THexobject): TokenPlacement {
    const registry = registryOf(board);
    if (!mayLieOn(registry, board, at, token)) return { kind: 'REFUSED', code: 'TOKEN_CELL_TAKEN' };
    registry.put(token, { board, at });
    return PLACED;
  }
}
