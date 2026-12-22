import type { BoardId } from '../boards/board-id';
import type { DomainEvent } from '../commands/types';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';

interface TokenEventBase {
  tokenId: string;
  boardId: BoardId;
}

export type TokenPlaced = DomainEvent<'TOKEN_PLACED', TokenEventBase & { at: IHexCoordinates }>;
export type TokenRemoved = DomainEvent<'TOKEN_REMOVED', TokenEventBase & { at: IHexCoordinates }>;
export type TokenMoved = DomainEvent<
  'TOKEN_MOVED',
  TokenEventBase & { from: IHexCoordinates; to: IHexCoordinates }
>;
export type TokenStateChanged = DomainEvent<
  'TOKEN_STATE_CHANGED',
  TokenEventBase & { at: IHexCoordinates; changed: string[] }
>;

export type TokenEvent = TokenPlaced | TokenRemoved | TokenMoved | TokenStateChanged;

export class TokenEventSink {
  private held: TokenEvent[] = [];

  get size(): number {
    return this.held.length;
  }

  push(event: TokenEvent): void {
    this.held.push(event);
  }

  peek(): readonly TokenEvent[] {
    return [...this.held];
  }

  drain(): TokenEvent[] {
    const drained = this.held;
    this.held = [];
    return drained;
  }
}
