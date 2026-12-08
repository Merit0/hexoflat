import type { ProgressState } from '../aggregates/progress-state';
import { DELVE_LOCATION } from '../registry/location-key';
import {
  closeDelve,
  currentLevelOf,
  openDelveAt,
  type DelveCloseReason,
  type DelveRecord,
} from '../delves/delve-record';
import { delveLevelSeed } from '../delves/delve-levels';
import { delveLevelBoardOf } from '../delves/delve-level-keys';
import type { DomainEvent } from '../commands/types';
import { gameDayAt } from '../game-day/game-day';
import type { HeroSight } from '../map/hero-fog';
import type { ServerWorld } from './server-world';
import { openBoard, type BoardSource } from './open-board';
import { ensureDelveEntryPuzzle } from './delve-entry-puzzle';
import type { GameBoards } from './game-boards';

export function delveLevelSource(record: DelveRecord): BoardSource {
  const level = currentLevelOf(record);
  const { recipe, params } = delveLevelBoardOf(record, level.kind);
  return {
    kind: 'RECIPE',
    locationKey: DELVE_LOCATION,
    mapId: level.mapId,
    worldSeed: delveLevelSeed(record.seed, level.index),
    recipe,
    params,
    pipelineVersion: record.generation?.pipelineVersion,
  };
}

export function createDelveWorld(
  record: DelveRecord,
  heroId: string,
  sight: HeroSight,
  game?: GameBoards,
): ServerWorld {
  const world = openBoard(delveLevelSource(record), { heroId, sight, game });
  ensureDelveEntryPuzzle(world, record);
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
