import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type HexMapModel from '../map/models/hex-map-model';
import type { HexTileModel } from '../map/models/hex-tile-model';
import { GameBoards } from './game-boards';
import { carryHero, type HeroBoard } from './hero-presence';
import { tokenCellOf } from './token-commands';
import type { HeroSight } from '../map/hero-fog';
import type { LocationKey } from '../registry/location-key';
import { catalogueBoardSource, openBoard } from './open-board';
import type { ServerWorld } from './server-world';

function loadIntoItsGame(board: HeroBoard): void {
  const game = GameBoards.ofBoard(board.map);
  if (game.boardOf(board.map.id) !== board.map) game.load(board);
}

export function heroTileOn(map: HexMapModel, heroId: string): HexTileModel | null {
  return tokenCellOf(map, heroId);
}

export function teleportHero(board: HeroBoard, at: IHexCoordinates | null | undefined): void {
  if (!at) {
    board.heroCoordinates = null;
    return;
  }
  loadIntoItsGame(board);
  carryHero(board, at);
}

export function standTestHeroBack(board: HeroBoard): void {
  teleportHero(board, board.heroCoordinates);
}

export function createServerWorld(
  locationKey: LocationKey,
  mapId: string,
  expeditionSeed: string,
  heroId: string,
  sight: HeroSight,
  game: GameBoards,
): ServerWorld {
  return openBoard(catalogueBoardSource(locationKey, mapId, expeditionSeed), {
    heroId,
    sight,
    game,
    presence: { mapId },
  });
}

export function createServerWorldWithoutHero(
  locationKey: LocationKey,
  mapId: string,
  expeditionSeed: string,
  heroId: string,
  sight: HeroSight,
  game: GameBoards,
): ServerWorld {
  return openBoard(catalogueBoardSource(locationKey, mapId, expeditionSeed), {
    heroId,
    sight,
    game,
  });
}

export function withTestHeroBack<T extends HeroBoard>(board: T): T {
  standTestHeroBack(board);
  return board;
}
