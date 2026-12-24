import { EHexobjectGroup, type THexobject } from '../abstraction/hexobject-abstraction';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type HexMapModel from '../map/models/hex-map-model';
import { coordinateKey } from '../utils/hex-utils';
import { mayLieOn, type TokenPlacement } from './croupier';
import { GameBoards } from './game-boards';
import type { HeroSight } from './hero-sight';
import { TokenRegistry } from './token-registry';

export interface HeroBoard {
  readonly map: HexMapModel;
  readonly returnHex: IHexCoordinates | null;
}

interface MovingHero {
  readonly id: string;
  readonly sight: HeroSight;
}

export class HeroPlacementRefusedError extends Error {
  override readonly name = 'HeroPlacementRefusedError';
  readonly code = 'HERO_PLACEMENT_REFUSED';

  constructor(
    readonly heroId: string,
    readonly boardId: string,
    at: IHexCoordinates,
  ) {
    super(`HERO_PLACEMENT_REFUSED: hero ${heroId} on ${boardId} at ${coordinateKey(at)}`);
  }
}

export function isHeroToken(token: THexobject): boolean {
  return token.groupType === EHexobjectGroup.HERO;
}

export function heroCellOf({ map }: Pick<HeroBoard, 'map'>): IHexCoordinates | null {
  const registry = TokenRegistry.required(map);
  const heroId = registry.idsOn(map).find((id) => isHeroToken(registry.get(id)!));
  return heroId === undefined ? null : registry.placeOf(heroId)!.at;
}

export function returnHexOf(board: HeroBoard): IHexCoordinates | null {
  return heroCellOf(board) ?? (board.returnHex && { ...board.returnHex });
}

function putHero(
  { croupier, tokens }: GameBoards,
  map: HexMapModel,
  heroId: string,
  at: IHexCoordinates,
): TokenPlacement {
  const place = tokens.placeOf(heroId);
  if (!place) return croupier.placeHero(map, at, heroId);
  if (place.board === map) return croupier.moveToken(map, heroId, at);
  if (!mayLieOn(tokens, map, at, tokens.get(heroId)!))
    return { kind: 'REFUSED', code: 'TOKEN_CELL_TAKEN' };
  return croupier.placeToken(map, at, croupier.removeToken(place.board, heroId));
}

export function moveHero(
  { map }: Pick<HeroBoard, 'map'>,
  hero: MovingHero,
  to: IHexCoordinates,
): void {
  const game = GameBoards.ofBoard(map);
  game.exploration.setSight(hero.id, hero.sight);
  if (putHero(game, map, hero.id, to).kind === 'REFUSED')
    throw new HeroPlacementRefusedError(hero.id, map.id, to);
}
