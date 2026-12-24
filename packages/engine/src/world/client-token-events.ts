import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type HexMapModel from '../map/models/hex-map-model';
import type { DomainEvent } from '../commands/types';
import { coordinateKey } from '../utils/hex-utils';
import { visibleTokensOf, type ProjectedBoard } from './client-projection';
import type { TokenEvent, TokenStateChanged } from './token-events';

export type ClientTokenEvent =
  | Exclude<TokenEvent, TokenStateChanged>
  | { type: 'TOKEN_STATE_CHANGED'; payload: Omit<TokenStateChanged['payload'], 'changed'> };

function spotOf(at: IHexCoordinates, tokenId: string): string {
  return `${coordinateKey(at)} ${tokenId}`;
}

export function visibleTokenSpots(map: HexMapModel, visibility: ProjectedBoard) {
  return new Map(
    visibleTokensOf(map, visibility).map(({ id, coordinates }) => [spotOf(coordinates, id), id]),
  );
}

export type VisibleTokenBoards = ReadonlyMap<string, ReadonlyMap<string, string>>;

export interface SquadEventProjection {
  visibleSquadIds: readonly string[];
}

export function projectSquadEvents(
  events: readonly DomainEvent[],
  { visibleSquadIds }: SquadEventProjection,
): DomainEvent[] {
  return events.flatMap((event) => {
    switch (event.type) {
      case 'AMBUSH':
      case 'BATTLE_REQUESTED':
        return [{ type: event.type, payload: {} }];
      case 'SQUAD_SCOUTED':
      case 'SQUAD_DEFEATED': {
        const { squadId } = event.payload as { squadId: string };
        return visibleSquadIds.includes(squadId) ? [{ type: event.type, payload: {} }] : [];
      }
      default:
        return [event];
    }
  });
}

export function projectTokenEvents(
  events: readonly TokenEvent[],
  before: VisibleTokenBoards,
  after: VisibleTokenBoards,
): ClientTokenEvent[] {
  const projected: ClientTokenEvent[] = [];
  for (const event of events) {
    const { boardId, tokenId } = event.payload;
    const wasVisible = (at: IHexCoordinates) =>
      before.get(boardId)?.has(spotOf(at, tokenId)) === true;
    const isVisible = (at: IHexCoordinates) =>
      after.get(boardId)?.has(spotOf(at, tokenId)) === true;
    switch (event.type) {
      case 'TOKEN_PLACED':
        if (isVisible(event.payload.at)) projected.push(event);
        break;
      case 'TOKEN_REMOVED':
        if (wasVisible(event.payload.at)) projected.push(event);
        break;
      case 'TOKEN_MOVED':
        if (wasVisible(event.payload.from) && isVisible(event.payload.to)) projected.push(event);
        break;
      case 'TOKEN_STATE_CHANGED': {
        const { at } = event.payload;
        const payload = { boardId, tokenId, at };
        if (wasVisible(at) && isVisible(at)) projected.push({ type: event.type, payload });
        break;
      }
    }
  }
  return projected;
}
