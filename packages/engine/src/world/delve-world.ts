import type { ProgressState } from '../aggregates/progress-state';
import { runBoardPipeline } from '../boards/pipeline/run-board-pipeline';
import { DELVE_LOCATION, delveProfileOf } from '../content/delves';
import {
  closeDelve,
  currentLevelOf,
  openDelveAt,
  releasedLevels,
  type DelveCloseReason,
  type DelveRecord,
  type DelvesState,
} from '../delves/delve-record';
import { delveLevelBoard, delveLevelSeed } from '../delves/delve-levels';
import type { DomainEvent } from '../commands/types';
import { gameDayAt } from '../game-day/game-day';
import { buildServerWorld, type ServerWorld } from './server-world';
import { startDelveEntryPuzzle } from './delve-entry-puzzle';
import { installDelveEntryQuest } from './delve-entry-quest';

export function createDelveWorld(record: DelveRecord, heroId: string): ServerWorld {
  const level = currentLevelOf(record);
  const { generation } = record;
  const { recipe, params } =
    generation?.boards[level.kind] ?? delveLevelBoard(delveProfileOf(record.profileId), level.kind);
  const worldSeed = delveLevelSeed(record.seed, level.index);
  const created = runBoardPipeline(recipe, {
    seed: worldSeed,
    params,
    pipelineVersion: generation?.pipelineVersion,
  });
  const world = buildServerWorld(
    { locationKey: DELVE_LOCATION, mapId: level.mapId, worldSeed, recipe, heroId },
    created,
  );
  if (level.kind === 'entry') {
    const puzzle = generation
      ? generation.entryPuzzle
      : delveProfileOf(record.profileId).entryPuzzle;
    if (puzzle) startDelveEntryPuzzle(world, puzzle);
    else installDelveEntryQuest(world, record);
  }
  return world;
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
