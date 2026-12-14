import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { GameBoards } from './game-boards';
import { carryHero, heroTileOn, liftHero, type HeroBoard } from './hero-presence';
import type { HeroSight } from '../map/hero-fog';
import type { LocationKey } from '../registry/location-key';
import { catalogueBoardSource, openBoard } from './open-board';
import type { ServerWorld } from './server-world';

const TEST_HERO = 'hero-1';

function loadIntoItsGame(board: HeroBoard): void {
  const game = GameBoards.ofBoard(board.map);
  if (game.boardOf(board.mapId) !== board.map) game.load(board);
}

export function teleportHero(
  board: HeroBoard,
  at: IHexCoordinates | null | undefined,
  heroId?: string,
): void {
  const standing = heroTileOn(board.map)?.actorTokenId ?? null;
  if (!at) {
    if (standing) liftHero(board, standing);
    board.heroCoordinates = null;
    return;
  }
  loadIntoItsGame(board);
  carryHero(board, board, heroId ?? standing ?? TEST_HERO, at);
}

export function standTestHeroBack(board: HeroBoard, heroId?: string): void {
  if (!heroTileOn(board.map, heroId)) teleportHero(board, board.heroCoordinates, heroId);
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

export function withTestHeroBack<T extends HeroBoard>(board: T, heroId?: string): T {
  standTestHeroBack(board, heroId);
  return board;
}
