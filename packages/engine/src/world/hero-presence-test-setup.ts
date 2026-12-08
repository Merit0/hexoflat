import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { heroTileOn, liftHero, relocateHero, type HeroBoard } from './hero-presence';

export function teleportHero(board: HeroBoard, at: IHexCoordinates | null | undefined): void {
  if (at) {
    relocateHero(board, at);
    return;
  }
  const heroId = heroTileOn(board.map)?.actorTokenId;
  if (heroId) liftHero(board, heroId);
  board.heroCoordinates = at ?? null;
}
