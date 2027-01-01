import { runOf } from '../chests/chest-test-setup';
import { EHexActionType } from '../enums/hex-action-type';
import { besideCell, take } from '../token-interaction/back-face-test-setup';
import { after, applied } from '../token-interaction/harvest-play-test-setup';
import { harvest, toolRun } from '../token-interaction/harvest-test-setup';
import { bareHanded } from '../token-interaction/production-harvest-test-setup';
import { parseCoordinateKey } from '../utils/hex-utils';
import { outcomeOf } from './back-outcome';
import { idsAt } from './drawn-token-test-setup';
import { exploreBoard } from './exploration-test-setup';
import { teleportHero } from './hero-presence-test-setup';
import type { ServerWorld } from './server-world';
import { tokenOnBoard } from './token-commands';
import { walkWorld } from './world-walk';
import { PLAIN_WALK } from './world-walk-test-setup';

const SEED_LIMIT = 2000;

export interface StackSpot {
  readonly cell: string;
  readonly beside: string;
}

export function withItemsOnly(world: ServerWorld, cell: string): ServerWorld {
  const tokens = idsAt(world, cell).map((id) => tokenOnBoard(world.map, id)!);
  const worldSeed = Array.from({ length: SEED_LIMIT }, (_, turn) => `items-${turn}`).find((seed) =>
    tokens.every((token) => {
      const outcome = outcomeOf(token, seed);
      return outcome?.type === 'TOKEN' && outcome.hexobjectKey !== 'cave-entrance';
    }),
  );
  if (!worldSeed) throw new Error('no seed gives five items');
  return { ...world, worldSeed };
}

export function mineTop(world: ServerWorld, cell: string) {
  const top = idsAt(world, cell).at(-1)!;
  const { run, pickaxe } = toolRun(world);
  const mined = after(run, applied(harvest(run, pickaxe, top, EHexActionType.MINE)));
  return { top, run, mined };
}

export function collectTop(world: ServerWorld, cell: string): void {
  const { top, mined } = mineTop(world, cell);
  applied(take(bareHanded(mined), top));
}

export function besideAgain(
  loaded: ServerWorld,
  { worldSeed }: ServerWorld,
  { cell, beside }: StackSpot,
): ServerWorld {
  return { ...besideCell(cell, beside, loaded), worldSeed };
}

export function walkOnto(world: ServerWorld, { cell, beside }: StackSpot) {
  exploreBoard(world.map);
  teleportHero(world, parseCoordinateKey(beside));
  return walkWorld(runOf(world), parseCoordinateKey(cell), PLAIN_WALK);
}
