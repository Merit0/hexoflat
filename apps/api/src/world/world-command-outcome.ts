import {
  foldQuestEvents,
  projectedBoardOf,
  type DomainEvent,
  type ProgressState,
  type ServerWorld,
} from '@hexoflat/engine';
import { trackGameDay } from '@hexoflat/engine/game-day/game-day';
import { squadBattleId } from '@hexoflat/engine/squads/squad-battle';
import { engagedSquads } from '@hexoflat/engine/squads/squad-state';
import { visibleTokenSpots } from '@hexoflat/engine/world/client-token-events';

export function worldEventSource(world: ServerWorld) {
  const visibility = projectedBoardOf(world, 'PLAYER');
  return { visibility, spots: visibleTokenSpots(world.map, visibility) };
}

export function battleIdForWorld(world: ServerWorld, events: readonly DomainEvent[]) {
  if (!events.some(({ type }) => type === 'BATTLE_REQUESTED')) return undefined;
  const { engagement, map, worldSeed } = world;
  const squads = engagement && engagedSquads(map, engagement);
  if (!squads) throw new Error('BATTLE_REQUEST_WITHOUT_SQUADS');
  return squadBattleId(worldSeed, squads);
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
