import type { ProgressState } from '../aggregates/progress-state';
import { openDelveAt, standsAtFreeExit } from '../delves/delve-record';
import type { ServerWorld } from './server-world';
import { respawnWorld } from './respawn-world';
import type { TravelArrival, TravelRun } from './travel-types';
import type { WorldOutcome } from './world-commands';

export function isExhausted(world: ServerWorld, progress: ProgressState): boolean {
  if (progress.knowledge.current > 0 || world.battle || world.engagement) return false;
  if (world.map.tiles.some((tile) => tile.pendingAction)) return false;
  const record = openDelveAt(progress.delves, world.mapId);
  return !!record && !standsAtFreeExit(record, world.mapId, world.heroCoordinates);
}

export type SettledOutcome =
  | (Extract<WorldOutcome, { ok: true }> & { respawn: TravelArrival | null })
  | Extract<WorldOutcome, { ok: false }>;

export function settleExhaustion(run: TravelRun, outcome: WorldOutcome): SettledOutcome {
  if (!outcome.ok) return outcome;
  const { world, progress, inventory } = outcome;
  if (!isExhausted(world, progress)) return { ...outcome, respawn: null };
  const respawn = respawnWorld({ ...run, world, progress, inventory }, 'EXHAUSTED');
  if (!respawn.ok) return respawn;
  return {
    ...outcome,
    progress: respawn.progress,
    events: [...outcome.events, ...respawn.events],
    respawn,
  };
}
