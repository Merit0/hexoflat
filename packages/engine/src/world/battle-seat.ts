import type { HeroState } from '../hero-movement/hero-state';
import { heroCellOf, seatHero } from './hero-presence';
import { heroAt, type WorldRun } from './world-commands';

export function battleHeroOf(run: WorldRun): HeroState | null {
  // T4c-8: remove seating
  seatHero(run.world, run.heroId);
  return heroAt(run, heroCellOf(run.world, run.heroId) ?? run.world.heroCoordinates);
}
