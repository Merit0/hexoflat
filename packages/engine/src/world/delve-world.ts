import type { ProgressState } from '../aggregates/progress-state';
import { BOARD_MODELS } from '../content/boards/models';
import { runBoardPipeline } from '../boards/pipeline/run-board-pipeline';
import { DELVE_LOCATION, delveProfileOf } from '../content/delves';
import {
  closeDelve,
  currentLevelOf,
  delveLevelSeed,
  openDelveAt,
  releasedLevels,
  type DelveCloseReason,
  type DelveRecord,
  type DelvesState,
} from '../delves/delve-record';
import type { DomainEvent } from '../commands/types';
import { gameDayAt } from '../game-day/game-day';
import { buildServerWorld, type ServerWorld } from './server-world';

export function createDelveWorld(record: DelveRecord, heroId: string): ServerWorld {
  const profile = delveProfileOf(record.profileId);
  const recipe = BOARD_MODELS[profile.caveRecipe];
  const level = currentLevelOf(record);
  const worldSeed = delveLevelSeed(record.seed, level.index);
  const created = runBoardPipeline(recipe, { seed: worldSeed, params: { tier: profile.tier } });
  return buildServerWorld(
    { locationKey: DELVE_LOCATION, mapId: level.mapId, worldSeed, recipe, heroId },
    created,
  );
}

export function closeDelveAt(
  progress: ProgressState,
  mapId: string,
  now: number,
  reason: DelveCloseReason,
): DomainEvent[] {
  const { delves } = progress;
  const record = openDelveAt(delves, mapId);
  if (!delves || !record) return [];
  const { heroId } = progress.knowledge;
  const dayId = gameDayAt(progress.day, now).day.id;
  const closed = closeDelve(delves, record, { heroId, dayId, reason });
  progress.delves = closed.delves;
  return closed.events;
}

export function removedWorlds(
  departed: ServerWorld,
  delves: DelvesState | undefined,
  events: readonly DomainEvent[],
): string[] {
  const released = releasedLevels(events);
  const ownerless =
    departed.locationKey === DELVE_LOCATION &&
    !openDelveAt(delves, departed.mapId) &&
    !released.includes(departed.mapId);
  return ownerless ? [...released, departed.mapId] : released;
}
