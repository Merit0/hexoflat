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

type TokenEventListener = (event: TokenEvent) => void;

export class TokenEventSink {
  private held: TokenEvent[] = [];
  private readonly listeners: TokenEventListener[] = [];

  get size(): number {
    return this.held.length;
  }

  push(event: TokenEvent): void {
    this.held.push(event);
    for (const listen of this.listeners) listen(event);
  }

  subscribe(listener: TokenEventListener): void {
    this.listeners.push(listener);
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
