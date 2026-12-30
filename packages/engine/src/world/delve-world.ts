import type { ProgressState } from '../aggregates/progress-state';
import { DELVE_LOCATION, locationRow } from '../registry/location-key';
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
import { returnHexOf } from './hero-presence';
import type { HeroSight } from './hero-sight';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type { ServerWorld } from './server-world';
import { layDelveBoundary } from './delve-boundary';
import { openGeneratedBoard, type RecipeSource } from './open-board';
import { croupierOf, type GameBoards } from './game-boards';
import { requireArrival } from './board-arrival';
import { freeCellNear } from './cell-entry';
import { boardCellsWithTokens } from './token-commands';
import { HexObjectFactory } from '../factory/hex-object-factory';

export class CaveExitRefusedError extends Error {
  override readonly name = 'CaveExitRefusedError';
  readonly code = 'CAVE_EXIT_REFUSED';

  constructor(readonly boardId: string) {
    super(`CAVE_EXIT_REFUSED: no exit token on ${boardId}`);
  }
}

export function delveLevelSource(record: DelveRecord): RecipeSource {
  const level = currentLevelOf(record);
  const { recipe, params } = delveLevelBoardOf(record, level.kind);
  return {
    kind: 'RECIPE',
    locationKey: DELVE_LOCATION,
    mapId: level.mapId,
    worldSeed: delveLevelSeed(record.seed, level.index),
    recipe,
    params,
    pipelineVersion: record.generation.pipelineVersion,
  };
}

function layExit(world: ServerWorld, doorway: IHexCoordinates | undefined): IHexCoordinates {
  const { map } = world;
  const at = doorway ?? requireArrival(returnHexOf(world), 'BOARD_ENTRY', world);
  const { entryObject } = locationRow(DELVE_LOCATION);
  if (!entryObject) throw new CaveExitRefusedError(map.id);
  const placement = croupierOf(map).placeNewToken(map, at, (id) =>
    HexObjectFactory.create(id, entryObject),
  );
  if (placement.kind === 'REFUSED') throw new CaveExitRefusedError(map.id);
  return at;
}

export function createDelveWorld(
  record: DelveRecord,
  heroId: string,
  sight: HeroSight,
  game: GameBoards,
): ServerWorld {
  const { world, map, border, doorway } = openGeneratedBoard(delveLevelSource(record), {
    heroId,
    sight,
    game,
  });
  const exit = layExit(world, doorway);
  const { boundary } = delveLevelBoardOf(record, currentLevelOf(record).kind).params;
  if (boundary) layDelveBoundary(map, border, boundary);
  world.returnHex = requireArrival(
    freeCellNear(boardCellsWithTokens(map), exit),
    'BOARD_ENTRY',
    world,
  );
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
