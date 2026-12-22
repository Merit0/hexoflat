import type { EHexobjectGroup, THexobject } from '../abstraction/hexobject-abstraction';
import HexMapModel, {
  type BoardIdentity,
  type ISerializedHexMap,
} from '../map/models/hex-map-model';
import { BoardNotLoadedError, TokenIdTakenError, TokenRegistry } from './token-registry';
import { TokenEventSink } from './token-events';
import { Croupier } from './croupier';
import { SaveDocumentInvalidError } from './save-document-error';

export interface LoadedBoard {
  mapId: string;
  map: HexMapModel;
}

const gamesOfRegistries = new WeakMap<TokenRegistry, GameBoards>();

export class GameBoards {
  readonly tokens: TokenRegistry;
  readonly tokenEvents = new TokenEventSink();
  readonly croupier: Croupier;
  private readonly boards = new Map<string, HexMapModel>();

  constructor(enabledTokenKinds: ReadonlySet<EHexobjectGroup> = new Set()) {
    this.croupier = new Croupier(enabledTokenKinds, this.tokenEvents);
    this.tokens = this.croupier.openRegistry();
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
    const staging = this.croupier.openRegistry();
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
    this.croupier.loadBoard(board.map, this.tokens);
    this.boards.set(board.mapId, board.map);
  }

  unload(mapId: string): void {
    const held = this.boards.get(mapId);
    if (!held) return;
    this.croupier.clearBoard(held);
    this.boards.delete(mapId);
  }

  loaded(): string[] {
    return [...this.boards.keys()];
  }

  boardOf(mapId: string): HexMapModel | null {
    return this.boards.get(mapId) ?? null;
  }

  tokenById(id: string): THexobject | null {
    return this.tokens.get(id);
  }

  placedOn(id: string): string | null {
    const place = this.tokens.placeOf(id);
    return place ? place.board.id : null;
  }
}

export function croupierOf(map: HexMapModel): Croupier {
  return GameBoards.ofBoard(map).croupier;
}

function assertCellsWithoutTokens({ tiles }: ISerializedHexMap): void {
  for (const cell of tiles)
    if ('encounter' in cell || 'hexobject' in cell || 'hiddenObject' in cell || !cell.coordinates)
      throw new SaveDocumentInvalidError('serialized board cell');
}

export function boardFromJson(
  raw: ISerializedHexMap,
  identity: BoardIdentity,
  tokens: TokenRegistry,
): HexMapModel {
  assertCellsWithoutTokens(raw);
  return tokens.adopt(HexMapModel.fromJSON(raw, identity));
}
