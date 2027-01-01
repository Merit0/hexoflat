import type { TBackOutcome, THexobject } from '../abstraction/hexobject-abstraction';
import { possibleOutcomesOf } from '../content/content-accessors';
import { HexObjectFactory } from '../factory/hex-object-factory';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type HexMapModel from '../map/models/hex-map-model';
import { HEXOBJECT_KEYS, type THexobjectKey } from '../registry/hexobjects-registry';
import { deepFreeze } from '../utils/freeze/deep-freeze';
import {
  acceptedTokenState,
  changedFields,
  initialTokenState,
  TokenStateRefusedError,
} from './token-mutation';
import { BoardNotLoadedError, TokenRegistry } from './token-registry';
import type { TokenEventSink } from './token-events';
import type { TokenPlace } from './placement';
import { fitsItsCell } from './token-stack';

export type TokenRefusal =
  | { readonly kind: 'REFUSED'; readonly code: 'TOKEN_CELL_TAKEN' | 'TOKEN_ID_TAKEN' }
  | {
      readonly kind: 'REFUSED';
      readonly code: 'TOKEN_STATE_REFUSED';
      readonly reasons: readonly string[];
    }
  | { readonly kind: 'REFUSED'; readonly tokenKind: THexobjectKey };
export type TokenPlacement = { readonly kind: 'PLACED' } | TokenRefusal;
export type NewTokenPlacement<T extends THexobject> =
  { readonly kind: 'PLACED'; readonly token: Readonly<T> } | TokenRefusal;
export type NewPairPlacement =
  | {
      readonly kind: 'PLACED';
      readonly first: Readonly<THexobject>;
      readonly second: Readonly<THexobject>;
    }
  | TokenRefusal;

type Admission = { readonly kind: 'ADMITTED'; readonly state: THexobject } | TokenRefusal;

const PLACED: TokenPlacement = { kind: 'PLACED' };

export class TokenMissingError extends Error {
  override readonly name = 'TokenMissingError';
  readonly code = 'TOKEN_MISSING';

  constructor(readonly tokenId: string) {
    super(`TOKEN_MISSING: no token ${tokenId} on the board`);
  }
}

function sealNestedState(token: THexobject): void {
  for (const value of Object.values(token)) deepFreeze(value);
}

class CroupierRegistry extends TokenRegistry {
  override put(...args: Parameters<TokenRegistry['put']>): void {
    super.put(...args);
    sealNestedState(args[0]);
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

function kindsOf({ hexobjectKey, twoSided }: THexobject): THexobjectKey[] {
  const outcomes: TBackOutcome[] = [...possibleOutcomesOf(hexobjectKey)];
  if (twoSided?.outcome) outcomes.push(twoSided.outcome);
  return [
    hexobjectKey,
    ...outcomes.flatMap((outcome) => (outcome.type === 'TOKEN' ? [outcome.hexobjectKey] : [])),
  ];
}

function heldOn(board: HexMapModel, id: string): { token: THexobject; at: IHexCoordinates } {
  const registry = registryOf(board);
  const place = registry.placeOf(id);
  const token = registry.get(id);
  if (!token || place?.board !== board) throw new TokenMissingError(id);
  return { token, at: place.at };
}

function writeState(live: THexobject, next: THexobject): void {
  const target = live as unknown as Record<string, unknown>;
  for (const key of Object.keys(target)) if (!(key in next)) delete target[key];
  Object.assign(target, next);
  sealNestedState(live);
}

export function mayLieOn(
  registry: TokenRegistry,
  board: HexMapModel,
  at: IHexCoordinates,
  token: THexobject,
  above: readonly THexobject[] = [],
): boolean {
  const others = registry.stackAt(board, at).filter(({ id }) => id !== token.id);
  const below = others.filter((held) => !above.includes(held));
  return fitsItsCell([...below, token, ...above], token);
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

  placeNewPair(first: TokenPlace, second: TokenPlace, key: THexobjectKey): NewPairPlacement {
    if (first.board.id === second.board.id) return { kind: 'REFUSED', code: 'TOKEN_CELL_TAKEN' };
    const a = HexObjectFactory.create(`play:t${this.nextSerial}`, key);
    const b = HexObjectFactory.create(`play:t${this.nextSerial + 1}`, key);
    const [checkedA, checkedB] = [this.admissionOf(first, a), this.admissionOf(second, b)];
    if (checkedA.kind === 'REFUSED') return checkedA;
    if (checkedB.kind === 'REFUSED') return checkedB;
    this.admit(first, a, checkedA.state);
    this.admit(second, b, checkedB.state);
    this.nextSerial += 2;
    this.placed(first, a);
    this.placed(second, b);
    return { kind: 'PLACED', first: a, second: b };
  }

  placeHero(board: HexMapModel, at: IHexCoordinates, heroId: string): TokenPlacement {
    return this.placeToken(board, at, HexObjectFactory.create(heroId, HEXOBJECT_KEYS.HERO));
  }

  placeToken(board: HexMapModel, at: IHexCoordinates, token: THexobject): TokenPlacement {
    const placement = this.restoreToken(board, at, token);
    if (placement.kind === 'PLACED') this.placed({ board, at }, token);
    return placement;
  }

  private placed({ board, at }: TokenPlace, token: THexobject): void {
    this.events.push({
      type: 'TOKEN_PLACED',
      payload: { tokenId: token.id, boardId: board.id, at: { ...at } },
    });
  }

  restoreToken(
    board: HexMapModel,
    at: IHexCoordinates,
    token: THexobject,
    above: readonly THexobject[] = [],
  ): TokenPlacement {
    const checked = this.admissionOf({ board, at }, token, above);
    if (checked.kind === 'REFUSED') return checked;
    this.admit({ board, at }, token, checked.state);
    for (const held of above) this.putOn({ board, at }, held);
    return PLACED;
  }

  private admissionOf(
    { board, at }: TokenPlace,
    token: THexobject,
    above: readonly THexobject[] = [],
  ): Admission {
    const disabled = kindsOf(token).find((kind) => !this.enabledTokenKinds.has(kind));
    if (disabled) return { kind: 'REFUSED', tokenKind: disabled };
    const registry = registryOf(board);
    if (registry.get(token.id)) return { kind: 'REFUSED', code: 'TOKEN_ID_TAKEN' };
    const checked = initialTokenState(token);
    if (checked.kind === 'REFUSED')
      return { kind: 'REFUSED', code: 'TOKEN_STATE_REFUSED', reasons: checked.reasons };
    if (!mayLieOn(registry, board, at, checked.state, above))
      return { kind: 'REFUSED', code: 'TOKEN_CELL_TAKEN' };
    return { kind: 'ADMITTED', state: checked.state };
  }

  private admit(place: TokenPlace, token: THexobject, state: THexobject): void {
    writeState(token, state);
    this.putOn(place, token);
  }

  removeToken(board: HexMapModel, id: string): THexobject {
    const { token, at } = heldOn(board, id);
    registryOf(board).take(id);
    this.events.push({ type: 'TOKEN_REMOVED', payload: { tokenId: id, boardId: board.id, at } });
    return token;
  }

  moveToken(board: HexMapModel, id: string, to: IHexCoordinates): TokenPlacement {
    const { token, at } = heldOn(board, id);
    if (!mayLieOn(registryOf(board), board, to, token))
      return { kind: 'REFUSED', code: 'TOKEN_CELL_TAKEN' };
    this.putOn({ board, at: to }, token);
    this.events.push({
      type: 'TOKEN_MOVED',
      payload: { tokenId: id, boardId: board.id, from: at, to: { ...to } },
    });
    return PLACED;
  }

  changeTokenState(board: HexMapModel, id: string, next: THexobject): void {
    const { token, at } = heldOn(board, id);
    const changed = changedFields(token, next);
    if (!changed.length) return;
    const accepted = acceptedTokenState(token, next);
    const cell = registryOf(board).stackAt(board, at);
    const changedCell = cell.map((held) => (held === token ? accepted : held));
    if (!fitsItsCell(changedCell, accepted))
      throw new TokenStateRefusedError(id, ['TOKEN_CELL_TAKEN']);
    writeState(token, accepted);
    this.events.push({
      type: 'TOKEN_STATE_CHANGED',
      payload: { tokenId: id, boardId: board.id, at, changed },
    });
  }

  private putOn({ board, at }: TokenPlace, token: THexobject): void {
    const registry = registryOf(board);
    registry.put(token, { board, at });
  }
}
