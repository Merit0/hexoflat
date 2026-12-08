import type { THexobject } from '../abstraction/hexobject-abstraction';
import type HexMapModel from '../map/models/hex-map-model';
import { TokenRegistry } from '../map/models/token-registry';

export interface LoadedBoard {
  mapId: string;
  map: HexMapModel;
}

export class GameBoards {
  readonly tokens = new TokenRegistry();
  private readonly boards = new Map<string, HexMapModel>();

  load(board: LoadedBoard): void {
    const held = this.boards.get(board.mapId);
    if (held === board.map) return;
    if (held) this.unload(board.mapId);
    board.map.tokens.moveTo(this.tokens);
    this.boards.set(board.mapId, board.map);
  }

  unload(mapId: string): void {
    const held = this.boards.get(mapId);
    if (!held) return;
    held.tokens.moveTo(new TokenRegistry());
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
    for (const [mapId, map] of this.boards) if (map.tokens.holds(id)) return mapId;
    return null;
  }
}
