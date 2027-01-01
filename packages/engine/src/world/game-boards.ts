import type { THexobject } from '../abstraction/hexobject-abstraction';
import type { THexobjectKey } from '../registry/hexobjects-registry';
import HexMapModel, {
  type BoardIdentity,
  type ISerializedHexMap,
} from '../map/models/hex-map-model';
import { BoardNotLoadedError, TokenIdTakenError, TokenRegistry } from './token-registry';
import { TokenEventSink } from './token-events';
import type { BoardExplorer } from './board-explorer';
import { Croupier } from './croupier';
import { Exploration } from './exploration';
import type { BoardId } from '../boards/board-id';

export interface LoadedBoard {
  map: HexMapModel;
}

const gamesOfRegistries = new WeakMap<TokenRegistry, GameBoards>();

export class GameBoards {
  readonly tokens: TokenRegistry;
  readonly tokenEvents = new TokenEventSink();
  readonly croupier: Croupier;
  readonly exploration: Exploration;
  private readonly boards = new Map<string, HexMapModel>();

  constructor(enabledTokenKinds: ReadonlySet<THexobjectKey> = new Set()) {
    this.croupier = new Croupier(enabledTokenKinds, this.tokenEvents);
    this.tokens = this.croupier.openRegistry();
    gamesOfRegistries.set(this.tokens, this);
    this.exploration = new Exploration(this.tokens);
    this.tokenEvents.subscribe((event) => this.exploration.follow(event));
  }

  static ofBoard(map: HexMapModel): GameBoards {
    const registry = TokenRegistry.of(map);
    const game = registry ? gamesOfRegistries.get(registry) : undefined;
    if (!game) throw new BoardNotLoadedError();
    return game;
  }

  open<T extends LoadedBoard>(id: string | null, build: (game: GameBoards) => T): T {
    if (id !== null) this.unload(id);
    const board = build(this);
    this.load(board);
    return board;
  }

  replace<T extends LoadedBoard>(
    previousId: string | undefined,
    build: (tokens: TokenRegistry) => T,
  ): T {
    const staging = this.croupier.openRegistry();
    gamesOfRegistries.set(staging, this);
    const board = build(staging);
    const replaced = new Set([previousId, board.map.id]);
    for (const id of staging.ids()) {
      const current = this.placedOn(id);
      if (current !== null && !replaced.has(current)) throw new TokenIdTakenError(id);
    }
    if (previousId !== undefined) this.unload(previousId);
    this.load(board);
    return board;
  }

  load(board: LoadedBoard): void {
    const { map } = board;
    const held = this.boardOf(map.id);
    if (held === map) return;
    const source = GameBoards.ofBoard(map);
    if (held) this.unload(map.id);
    this.exploration.takeOver(map, source.exploration);
    this.croupier.loadBoard(map, this.tokens);
    this.boards.set(map.id, map);
  }

  unload(id: string): void {
    const held = this.boardOf(id);
    if (!held) return;
    this.croupier.clearBoard(held);
    this.boards.delete(held.id);
  }

  loaded(): string[] {
    return [...this.boards.keys()];
  }

  boardOf(id: string): HexMapModel | null {
    return this.boards.get(id) ?? null;
  }

  tokenById(id: string): Readonly<THexobject> | null {
    return this.tokens.get(id);
  }

  placedOn(id: string): BoardId | null {
    const place = this.tokens.placeOf(id);
    return place ? place.board.id : null;
  }
}

export function croupierOf(map: HexMapModel): Croupier {
  return GameBoards.ofBoard(map).croupier;
}

export function explorerOf(map: HexMapModel): BoardExplorer {
  return GameBoards.ofBoard(map).exploration.of(map);
}

export function boardFromJson(
  raw: Pick<ISerializedHexMap, 'cells'>,
  identity: BoardIdentity,
  tokens: TokenRegistry,
): HexMapModel {
  return tokens.adopt(HexMapModel.fromJSON(raw, identity));
}
