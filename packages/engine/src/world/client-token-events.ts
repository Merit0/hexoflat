import { explorerOf } from './game-boards';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type HexMapModel from '../map/models/hex-map-model';
import type { DomainEvent } from '../commands/types';
import { coordinateKey } from '../utils/hex-utils';
import type { ProjectedBoard } from './client-projection';
import { tokenOn } from './token-commands';
import type { TokenEvent, TokenStateChanged } from './token-events';

export type ClientTokenEvent =
  | Exclude<TokenEvent, TokenStateChanged>
  | { type: 'TOKEN_STATE_CHANGED'; payload: Omit<TokenStateChanged['payload'], 'changed'> };

export function visibleTokenSpots(map: HexMapModel, visibility: ProjectedBoard) {
  const spots = new Map<string, string>();
  const explorer = explorerOf(map);
  for (const tile of map.cells) {
    const token = tokenOn(map, tile);
    if (
      token &&
      (visibility === 'UNFOGGED' || explorer.isExplored(tile.coordinates) || token.alwaysVisible)
    )
      spots.set(coordinateKey(tile.coordinates), token.id);
  }
  return spots;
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
      before.get(boardId)?.get(coordinateKey(at)) === tokenId;
    const isVisible = (at: IHexCoordinates) =>
      after.get(boardId)?.get(coordinateKey(at)) === tokenId;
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
