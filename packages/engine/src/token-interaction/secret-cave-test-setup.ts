import { EHexActionType } from '../enums/hex-action-type';
import { outcomeOf } from '../world/back-outcome';
import { exploreCells } from '../world/exploration-test-setup';
import type { ServerWorld } from '../world/server-world';
import { tokenCellOf, tokenOnBoard, tokensOnBoard } from '../world/token-commands';
import type { TravelArrival, TravelOutcome, TravelRun } from '../world/travel-types';
import { enter, travelRun } from './back-face-test-setup';
import { after, applied, pile } from './harvest-play-test-setup';
import { harvest, toolRun } from './harvest-test-setup';

const SEED_LIMIT = 20_000;
const CAVE_KIND = 'cave-entrance';

export function arrived(outcome: TravelOutcome): TravelArrival {
  if (!outcome.ok) throw new Error(outcome.code);
  return outcome;
}

function showsCave({ map }: ServerWorld, id: string, seed: string): boolean {
  const outcome = outcomeOf(tokenOnBoard(map, id)!, seed);
  return outcome?.type === 'TOKEN' && outcome.hexobjectKey === CAVE_KIND;
}

export function minedCave(count: number, caves = 1) {
  const { world: board, ids } = pile('boulder', count);
  const hollow = ids.slice(-caves);
  const worldSeed = Array.from({ length: SEED_LIMIT }, (_, turn) => `secret-${turn}`).find((seed) =>
    hollow.every((id) => showsCave(board, id, seed)),
  );
  if (!worldSeed) throw new Error(`no seed shows ${caves} caves`);
  const world = { ...board, worldSeed };
  const top = ids.at(-1)!;
  const { run, pickaxe } = toolRun(world);
  const mined = after(run, applied(harvest(run, pickaxe, top, EHexActionType.MINE)));
  return { world, ids, top, mined, pickaxe };
}

export function goInside(world: ServerWorld, id: string, progress: TravelRun['progress']) {
  const visitor = travelRun(world, { progress });
  const inside = arrived(enter(visitor, id));
  return { inside, run: insideRun(visitor, inside) };
}

export function insideRun(visitor: TravelRun, { destination, progress }: TravelArrival): TravelRun {
  return { ...visitor, world: destination, progress };
}

export function exitOf({ map }: ServerWorld) {
  const { id } = tokensOnBoard(map).find(({ hexobjectKey }) => hexobjectKey === 'cave-exit')!;
  const at = tokenCellOf(map, id)!.coordinates;
  exploreCells(map, at);
  return { id, at };
}

export const goHome = (run: TravelRun) => enter(run, exitOf(run.world).id);
export const consumedIn = ({ events }: Pick<TravelArrival, 'events'>) =>
  events.filter(({ type }) => type === 'ENTRANCE_CONSUMED');
