import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type HexMapModel from '../map/models/hex-map-model';
import { coordinateKey } from '../utils/hex-utils';

export const TOKEN_LEVELS = ['on', 'above'] as const;
export type TokenLevel = (typeof TOKEN_LEVELS)[number];

export interface TokenPlace {
  readonly board: HexMapModel;
  readonly at: IHexCoordinates;
  readonly level: TokenLevel;
}

export class Placement {
  private readonly boards = new Map<HexMapModel, Map<string, readonly string[]>>();
  private readonly places = new Map<string, TokenPlace>();

  placeOf(id: string): TokenPlace | null {
    const place = this.places.get(id);
    return place ? { ...place, at: { ...place.at } } : null;
  }

  stackAt(board: HexMapModel, at: IHexCoordinates): readonly string[] {
    return this.boards.get(board)?.get(coordinateKey(at)) ?? [];
  }

  stacksOn(board: HexMapModel): ReadonlyMap<string, readonly string[]> {
    return new Map(this.boards.get(board));
  }

  idsOn(board: HexMapModel): string[] {
    return [...this.places].filter(([, place]) => place.board === board).map(([id]) => id);
  }

  put(id: string, { board, at, level }: TokenPlace): void {
    this.remove(id);
    const cells = this.boards.get(board) ?? new Map<string, readonly string[]>();
    const key = coordinateKey(at);
    cells.set(key, [...(cells.get(key) ?? []), id]);
    this.boards.set(board, cells);
    this.places.set(id, { board, at: { ...at }, level });
  }

  remove(id: string): void {
    const place = this.places.get(id);
    if (!place) return;
    this.places.delete(id);
    const cells = this.boards.get(place.board)!;
    const key = coordinateKey(place.at);
    const stack = cells.get(key)!.filter((held) => held !== id);
    if (stack.length) cells.set(key, stack);
    else cells.delete(key);
    if (!cells.size) this.boards.delete(place.board);
  }
}
