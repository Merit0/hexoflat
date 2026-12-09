import type { DomainEvent } from '../commands/types';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type { TokenLayer } from '../map/models/board-token-store';
import type { ActorKind } from '../actors/actor-command';

export type TokenActor = ActorKind;

export interface TokenSpot {
  at: IHexCoordinates;
  layer: TokenLayer;
}

interface TokenEventBase {
  actor: TokenActor;
  tokenId: string;
  boardId: string | null;
}

export type TokenPlaced = DomainEvent<'TOKEN_PLACED', TokenEventBase & TokenSpot>;
export type TokenRemoved = DomainEvent<'TOKEN_REMOVED', TokenEventBase & TokenSpot>;
export type TokenMoved = DomainEvent<
  'TOKEN_MOVED',
  TokenEventBase & { from: TokenSpot; to: TokenSpot }
>;
export type TokenStateChanged = DomainEvent<
  'TOKEN_STATE_CHANGED',
  TokenEventBase & TokenSpot & { changed: string[] }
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
