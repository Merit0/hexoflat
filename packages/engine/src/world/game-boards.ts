import type { EHexobjectGroup, THexobject } from '../abstraction/hexobject-abstraction';
import HexMapModel, {
  type BoardJsonOptions,
  type ISerializedHexMap,
} from '../map/models/hex-map-model';
import {
  BoardNotLoadedError,
  TokenIdTakenError,
  TokenRegistry,
} from '../map/models/token-registry';
import { TokenEventSink } from './token-events';

export interface LoadedBoard {
  mapId: string;
  map: HexMapModel;
}

const gamesOfRegistries = new WeakMap<TokenRegistry, GameBoards>();

export function newBoard(tokens: TokenRegistry): HexMapModel {
  return tokens.adopt(new HexMapModel());
}

export class GameBoards {
  readonly tokens = new TokenRegistry();
  readonly tokenEvents = new TokenEventSink();
  private readonly boards = new Map<string, HexMapModel>();
  private readonly boardIds = new WeakMap<HexMapModel, string>();

  constructor(readonly enabledTokenKinds: ReadonlySet<EHexobjectGroup> = new Set()) {
    gamesOfRegistries.set(this.tokens, this);
  }

  static ofBoard(map: HexMapModel): GameBoards {
    const registry = TokenRegistry.of(map);
    const game = registry ? gamesOfRegistries.get(registry) : undefined;
    if (!game) throw new BoardNotLoadedError();
    return game;
  }

  open<T extends LoadedBoard>(mapId: string | null, build: (game: GameBoards) => T): T {
    if (mapId !== null) this.unload(mapId);
    const board = build(this);
    this.load(board);
    return board;
  }

  replace<T extends LoadedBoard>(
    previousId: string | undefined,
    build: (tokens: TokenRegistry) => T,
  ): T {
    const staging = new TokenRegistry();
    gamesOfRegistries.set(staging, this);
    const board = build(staging);
    const replaced = new Set([previousId, board.mapId]);
    for (const id of staging.ids()) {
      const current = this.placedOn(id);
      if (current !== null && !replaced.has(current)) throw new TokenIdTakenError(id);
    }
    if (previousId !== undefined) this.unload(previousId);
    this.load(board);
    return board;
  }

  load(board: LoadedBoard): void {
    const held = this.boards.get(board.mapId);
    if (held === board.map) return;
    if (!TokenRegistry.of(board.map)) throw new BoardNotLoadedError();
    if (held) this.unload(board.mapId);
    this.tokens.adopt(board.map);
    this.boards.set(board.mapId, board.map);
    this.boardIds.set(board.map, board.mapId);
  }

  unload(mapId: string): void {
    const held = this.boards.get(mapId);
    if (!held) return;
    this.tokens.release(held);
    this.boards.delete(mapId);
    this.boardIds.delete(held);
  }

  loaded(): string[] {
    return [...this.boards.keys()];
  }

  boardOf(mapId: string): HexMapModel | null {
    return this.boards.get(mapId) ?? null;
  }

  boardIdOf(map: HexMapModel): string | null {
    return this.boardIds.get(map) ?? null;
  }

  tokenById(id: string): THexobject | null {
    return this.tokens.get(id);
  }

  placedOn(id: string): string | null {
    const place = this.tokens.placeOf(id);
    return place ? this.boardIdOf(place.board) : null;
  }
}

export function boardFromJson(
  raw: ISerializedHexMap,
  now: number,
  options: BoardJsonOptions & { tokens: TokenRegistry },
): HexMapModel {
  const { tokens, ...rest } = options;
  return tokens.adopt(HexMapModel.fromJSON(raw, now, rest));
}
