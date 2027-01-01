import type { THexobject } from '../abstraction/hexobject-abstraction';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type HexMapModel from '../map/models/hex-map-model';
import { Placement, type TokenPlace } from './placement';

export class BoardNotLoadedError extends Error {
  readonly code = 'BOARD_NOT_LOADED';

  constructor() {
    super('The board is not loaded into a game; its tokens cannot be read');
    this.name = 'BoardNotLoadedError';
  }
}

export class TokenIdTakenError extends Error {
  readonly code = 'TOKEN_ID_TAKEN';

  constructor(readonly id: string) {
    super(`Token id ${id} is already held by another token`);
    this.name = 'TokenIdTakenError';
  }
}

const registriesOfBoards = new WeakMap<HexMapModel, TokenRegistry>();

export class BoardHeldError extends Error {
  readonly code = 'BOARD_HELD';

  constructor() {
    super('The board is loaded into another game; only its croupier can hand it over');
    this.name = 'BoardHeldError';
  }
}

export abstract class TokenRegistry {
  private readonly tokens = new Map<string, THexobject>();
  private readonly placement = new Placement();

  static of(board: HexMapModel): TokenRegistry | null {
    return registriesOfBoards.get(board) ?? null;
  }

  static required(board: HexMapModel): TokenRegistry {
    const registry = registriesOfBoards.get(board);
    if (!registry) throw new BoardNotLoadedError();
    return registry;
  }

  adopt(board: HexMapModel): HexMapModel {
    const current = registriesOfBoards.get(board);
    if (current && current !== this) throw new BoardHeldError();
    registriesOfBoards.set(board, this);
    return board;
  }

  protected release(board: HexMapModel): void {
    if (registriesOfBoards.get(board) !== this) return;
    for (const id of this.idsOn(board)) this.take(id);
    registriesOfBoards.delete(board);
  }

  get size(): number {
    return this.tokens.size;
  }

  get(id: string): Readonly<THexobject> | null {
    return this.tokens.get(id) ?? null;
  }

  ids(): string[] {
    return [...this.tokens.keys()];
  }

  placeOf(id: string): TokenPlace | null {
    return this.placement.placeOf(id);
  }

  stackAt(board: HexMapModel, at: IHexCoordinates): readonly Readonly<THexobject>[] {
    if (registriesOfBoards.get(board) !== this) throw new BoardNotLoadedError();
    return this.placement.stackAt(board, at).map((id) => this.tokens.get(id)!);
  }

  stacksOn(board: HexMapModel): ReadonlyMap<string, readonly Readonly<THexobject>[]> {
    return new Map(
      [...this.placement.stacksOn(board)].map(([at, ids]) => [
        at,
        ids.map((id) => this.tokens.get(id)!),
      ]),
    );
  }

  idsOn(board: HexMapModel): string[] {
    return this.placement.idsOn(board);
  }

  holds(board: HexMapModel, id: string): boolean {
    return this.placement.placeOf(id)?.board === board;
  }

  accepts(token: THexobject): boolean {
    const held = this.tokens.get(token.id);
    return !held || held === token;
  }

  protected put(token: THexobject, place: TokenPlace): void {
    if (!this.accepts(token)) throw new TokenIdTakenError(token.id);
    this.placement.put(token.id, place);
    this.tokens.set(token.id, token);
  }

  protected take(id: string): void {
    this.placement.remove(id);
    this.tokens.delete(id);
  }

  protected handOver(board: HexMapModel, target: TokenRegistry): void {
    const moving = [...this.placement.stacksOn(board).values()]
      .flat()
      .map((id) => ({ token: this.tokens.get(id)!, place: this.placement.placeOf(id)! }));
    const refused = moving.find(({ token }) => !target.accepts(token));
    if (refused) throw new TokenIdTakenError(refused.token.id);
    this.release(board);
    target.adopt(board);
    for (const { token, place } of moving) target.put(token, place);
  }
}
