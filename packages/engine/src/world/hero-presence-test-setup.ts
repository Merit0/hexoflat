import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type { THexobject } from '../abstraction/hexobject-abstraction';
import type HexMapModel from '../map/models/hex-map-model';
import type { HexTileModel } from '../map/models/hex-tile-model';
import { GameBoards } from './game-boards';
import { carryHero, type HeroBoard } from './hero-presence';
import { removeToken, tokenIdOn } from './token-commands';
import type { HeroSight } from '../map/hero-fog';
import type { LocationKey } from '../registry/location-key';
import { catalogueBoardSource, openBoard } from './open-board';
import type { ServerWorld } from './server-world';

const TEST_HERO = 'hero-1';

function loadIntoItsGame(board: HeroBoard): void {
  const game = GameBoards.ofBoard(board.map);
  if (game.boardOf(board.mapId) !== board.map) game.load(board);
}

export function heroTileOn(map: HexMapModel, heroId = TEST_HERO): HexTileModel | null {
  return map.tiles.find((tile) => tokenIdOn(map, tile, 'ACTOR') === heroId) ?? null;
}

export function liftHero(board: HeroBoard, heroId = TEST_HERO): THexobject | null {
  const tile = heroTileOn(board.map, heroId);
  return tile ? removeToken('CROUPIER', board.map, tile, 'ACTOR') : null;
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
