import {
  foldQuestEvents,
  projectedBoardOf,
  type DomainEvent,
  type ProgressState,
  type ServerWorld,
  type WorldRun,
} from '@hexoflat/engine';
import { trackGameDay } from '@hexoflat/engine/game-day/game-day';
import { worldReachOf } from '@hexoflat/engine/world/world-walk';
import { visibleTokenSpots } from '@hexoflat/engine/world/client-token-events';

export function reachOnHeldWorld(
  world: ServerWorld | null,
  mover: Pick<WorldRun, 'progress' | 'inventory'>,
) {
  return world && mover.progress.presence?.mapId === world.map.id ? worldReachOf(world, mover) : [];
}

export function worldEventSource(world: ServerWorld) {
  const visibility = projectedBoardOf(world, 'PLAYER');
  return { visibility, spots: visibleTokenSpots(world.map, visibility) };
}

export function trackWorldProgress<T extends { ok: boolean; events: DomainEvent[] }>(
  before: ProgressState,
  outcome: T,
  now: number,
): T {
  if (!outcome.ok || !('progress' in outcome)) return outcome;
  const folded = foldQuestEvents(
    outcome as T & { progress: ProgressState },
    before.presence?.locationKey,
  );
  return 'rejected' in outcome && outcome.rejected ? folded : trackGameDay(before, folded, now);
}
