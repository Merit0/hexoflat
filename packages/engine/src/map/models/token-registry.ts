import type { THexobject } from '../../abstraction/hexobject-abstraction';
import type { IHexCoordinates } from '../interfaces/hex-tile-config-interface';
import type HexMapModel from './hex-map-model';

export type TokenLayer = 'TOP' | 'COVERED' | 'ACTOR';

export const TOKEN_LAYERS: readonly TokenLayer[] = ['TOP', 'COVERED', 'ACTOR'];

export interface TokenPlace {
  board: HexMapModel;
  at: IHexCoordinates;
  layer: TokenLayer;
}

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

interface PlacedToken {
  token: THexobject;
  place: TokenPlace;
}

const registriesOfBoards = new WeakMap<HexMapModel, TokenRegistry>();

const cellKey = (at: IHexCoordinates, layer: TokenLayer): string =>
  `${at.columnIndex}:${at.rowIndex}:${layer}`;

export class TokenRegistry {
  private readonly placed = new Map<string, PlacedToken>();
  private readonly cells = new Map<HexMapModel, Map<string, string>>();

  static of(board: HexMapModel): TokenRegistry | null {
    return registriesOfBoards.get(board) ?? null;
  }

  adopt(board: HexMapModel): HexMapModel {
    const current = registriesOfBoards.get(board);
    if (current === this) return board;
    if (current) current.handOver(board, this);
    else {
      registriesOfBoards.set(board, this);
      this.cells.set(board, new Map());
    }
    return board;
  }

  release(board: HexMapModel): void {
    if (registriesOfBoards.get(board) !== this) return;
    for (const id of this.idsOn(board)) this.placed.delete(id);
    this.cells.delete(board);
    registriesOfBoards.delete(board);
  }

  get size(): number {
    return this.placed.size;
  }

  get(id: string): THexobject | null {
    return this.placed.get(id)?.token ?? null;
  }

  ids(): string[] {
    return [...this.placed.keys()];
  }

  placeOf(id: string): TokenPlace | null {
    const placed = this.placed.get(id);
    return placed ? { ...placed.place, at: { ...placed.place.at } } : null;
  }

  idAt(board: HexMapModel, at: IHexCoordinates, layer: TokenLayer): string | null {
    return this.boardCells(board).get(cellKey(at, layer)) ?? null;
  }

  idsOn(board: HexMapModel, layer?: TokenLayer): string[] {
    return [...this.placed]
      .filter(([, { place }]) => place.board === board && (!layer || place.layer === layer))
      .map(([id]) => id);
  }

  holds(board: HexMapModel, id: string): boolean {
    return this.placed.get(id)?.place.board === board;
  }

  accepts(token: THexobject): boolean {
    const placed = this.placed.get(token.id);
    return !placed || placed.token === token;
  }

  put(token: THexobject, place: TokenPlace): void {
    const cells = this.boardCells(place.board);
    const key = cellKey(place.at, place.layer);
    const held = cells.get(key);
    if (held !== undefined && held !== token.id) throw new TokenIdTakenError(held);
    const placed = this.placed.get(token.id);
    if (placed && placed.token !== token) throw new TokenIdTakenError(token.id);
    if (placed) this.take(token.id);
    this.placed.set(token.id, { token, place: { ...place, at: { ...place.at } } });
    cells.set(key, token.id);
  }

  replace(token: THexobject): void {
    const placed = this.placed.get(token.id);
    if (placed) placed.token = token;
  }

  take(id: string): THexobject | null {
    const placed = this.placed.get(id);
    if (!placed) return null;
    this.placed.delete(id);
    this.cells.get(placed.place.board)?.delete(cellKey(placed.place.at, placed.place.layer));
    return placed.token;
  }

  private boardCells(board: HexMapModel): Map<string, string> {
    if (registriesOfBoards.get(board) !== this) throw new BoardNotLoadedError();
    return this.cells.get(board)!;
  }

  private handOver(board: HexMapModel, target: TokenRegistry): void {
    const moving = this.idsOn(board).map((id) => this.placed.get(id)!);
    const refused = moving.find(({ token }) => !target.accepts(token));
    if (refused) throw new TokenIdTakenError(refused.token.id);
    this.release(board);
    target.adopt(board);
    for (const { token, place } of moving) target.put(token, place);
  }
}
