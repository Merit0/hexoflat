import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type HexMapModel from '../map/models/hex-map-model';
import type { HexTileModel } from '../map/models/hex-tile-model';
import type { LocationKey } from '../registry/location-key';
import { GameBoards } from './game-boards';
import { isHeroToken, moveHero, returnHexOf, type HeroBoard } from './hero-presence';
import type { HeroSight } from './hero-sight';
import { NO_GEAR } from './hero-sight-test-setup';
import { catalogueBoardSource, openBoard } from './open-board';
import type { ServerWorld } from './server-world';
import { tokenCellOf } from './token-commands';

const TEST_HERO = 'hero-1';

export function heroTileOn(map: HexMapModel, heroId: string): HexTileModel | null {
  return tokenCellOf(map, heroId);
}

export function heroIdOn(map: HexMapModel): string | null {
  const { tokens } = GameBoards.ofBoard(map);
  return tokens.idsOn(map).find((id) => isHeroToken(tokens.get(id)!)) ?? null;
}

export function teleportHero(
  { map }: Pick<HeroBoard, 'map'>,
  at: IHexCoordinates,
  sight: HeroSight = NO_GEAR,
): void {
  moveHero({ map }, { id: heroIdOn(map) ?? TEST_HERO, sight }, at);
}

export function takeHeroAway(world: ServerWorld): void {
  const heroId = heroIdOn(world.map);
  if (heroId !== null) GameBoards.ofBoard(world.map).croupier.removeToken(world.map, heroId);
  world.returnHex = null;
}

export function withTestHeroBack<T extends HeroBoard>(board: T): T {
  teleportHero(board, returnHexOf(board)!);
  return board;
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
