import type HexMapModel from '../map/models/hex-map-model';
import type { DomainEvent } from '../commands/types';
import { coordinateKey } from '../utils/hex-utils';
import type { ProjectedBoard } from './client-projection';
import { tokenIdOn, tokenOn } from './token-commands';
import type { TokenEvent, TokenSpot, TokenStateChanged } from './token-events';

export type ClientTokenEvent =
  | Exclude<TokenEvent, TokenStateChanged>
  | { type: 'TOKEN_STATE_CHANGED'; payload: Omit<TokenStateChanged['payload'], 'changed'> };

function spotKey({ at, layer }: TokenSpot): string {
  return `${layer}:${coordinateKey(at)}`;
}

export function visibleTokenSpots(map: HexMapModel, visibility: ProjectedBoard) {
  const spots = new Map<string, string>();
  for (const tile of map.tiles) {
    const revealed = visibility === 'UNFOGGED' || tile.isRevealed;
    const top = tokenIdOn(map, tile);
    if (top && (revealed || tokenOn(map, tile)?.alwaysVisible)) {
      spots.set(spotKey({ at: tile.coordinates, layer: 'TOP' }), top);
    }
    const actor = tokenIdOn(map, tile, 'ACTOR');
    if (actor && revealed) {
      spots.set(spotKey({ at: tile.coordinates, layer: 'ACTOR' }), actor);
    }
  }
  return spots;
}

export type VisibleTokenBoards = ReadonlyMap<string, ReadonlyMap<string, string>>;

export interface SquadEventProjection {
  battleId?: string;
  visibleSquadIds: readonly string[];
}

export function projectSquadEvents(
  events: readonly DomainEvent[],
  { battleId, visibleSquadIds }: SquadEventProjection,
): DomainEvent[] {
  return events.flatMap((event) => {
    switch (event.type) {
      case 'AMBUSH':
      case 'BATTLE_REQUESTED':
      case 'BATTLE_CLOSED':
        return battleId ? [{ type: event.type, payload: { battleId } }] : [];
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
    if (!boardId) continue;
    const wasVisible = (spot: TokenSpot) => before.get(boardId)?.get(spotKey(spot)) === tokenId;
    const isVisible = (spot: TokenSpot) => after.get(boardId)?.get(spotKey(spot)) === tokenId;
    switch (event.type) {
      case 'TOKEN_PLACED':
        if (isVisible(event.payload)) projected.push(event);
        break;
      case 'TOKEN_REMOVED':
        if (wasVisible(event.payload)) projected.push(event);
        break;
      case 'TOKEN_MOVED':
        if (wasVisible(event.payload.from) && isVisible(event.payload.to)) projected.push(event);
        break;
      case 'TOKEN_STATE_CHANGED': {
        const { actor, at, layer } = event.payload;
        const payload = { actor, boardId, tokenId, at, layer };
        if (wasVisible(payload) && isVisible(payload))
          projected.push({ type: event.type, payload });
        break;
      }
    }
  }
  return projected;
}
