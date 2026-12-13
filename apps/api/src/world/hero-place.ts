import type { ServerWorld } from '@hexoflat/engine';
import type { Presence } from '@hexoflat/engine/aggregates/progress-state';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import { NoArrivalError, requireArrival } from '@hexoflat/engine/world/board-arrival';
import type { GameBoards } from '@hexoflat/engine/world/game-boards';
import { heroSpotOf, heroToken, placeHero, transferHero } from '@hexoflat/engine/world/hero-token';
import { battleBoardMapId } from '@hexoflat/engine/battle/battle-field';

type Board = Pick<ServerWorld, 'locationKey' | 'mapId' | 'heroCoordinates'> &
  Pick<Partial<ServerWorld>, 'battle'>;

function standingCellOn(game: GameBoards, heroId: string, board: Board): IHexCoordinates | null {
  const spot = heroSpotOf(game, heroId);
  if (spot?.mapId === board.mapId && spot.layer === 'ACTOR') return { ...spot.tile.coordinates };
  if (board.battle && spot?.mapId === battleBoardMapId(board.battle.id))
    return board.heroCoordinates;
  return null;
}

export function heroPlaceOf(game: GameBoards, heroId: string, board: Board): Presence {
  const spot = heroSpotOf(game, heroId);
  if (board.battle && spot?.mapId === battleBoardMapId(board.battle.id)) {
    return {
      locationKey: board.locationKey,
      mapId: spot.mapId,
      coordinates: { ...spot.tile.coordinates },
    };
  }
  return publicHeroPlaceOf(game, heroId, board);
}

export function publicHeroPlaceOf(game: GameBoards, heroId: string, board: Board): Presence {
  const at = standingCellOn(game, heroId, board);
  if (!at) throw new NoArrivalError('PRESENCE', board.locationKey, board.mapId);
  return { locationKey: board.locationKey, mapId: board.mapId, coordinates: at };
}

export function returnCellOf(
  game: GameBoards,
  heroId: string,
  board: Board,
): IHexCoordinates | null {
  const at = standingCellOn(game, heroId, board) ?? board.heroCoordinates;
  return at ? { ...at } : null;
}

export function standHeroOn(game: GameBoards, heroId: string, board: Board): void {
  const spot = heroSpotOf(game, heroId);
  if (standingCellOn(game, heroId, board)) return;
  const at = requireArrival(board.heroCoordinates, 'PRESENCE', board);
  if (spot) transferHero('CROUPIER', game, heroId, board.mapId, at);
  else placeHero('CROUPIER', game, board.mapId, at, heroToken(heroId));
}
