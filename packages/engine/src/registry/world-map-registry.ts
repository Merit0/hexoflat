import { fogPolicyOf } from '../boards/board-fog-policy';
import { contentKey } from '../content/content-keys';
import type { EDimension } from '../dimensions/dimensions';
import { locationDimensionSchema } from '../dimensions/dimensions';
import type HexMapModel from '../map/models/hex-map-model';
import type { TFogPolicy } from '../map/models/hex-map-model';
import type { THexobjectKey } from './hexobjects-registry';
import { LOCATION_KEYS, locationRow, type LocationKey } from './location-key';
import type { BoardKind } from './board-kind';
import type { BoardDescriptor } from '../boards/board-descriptors';
import { runBoardPipeline } from '../boards/pipeline/run-board-pipeline';
import type { BoardGeneration } from '../boards/pipeline/generation-diagnostics';
import type { StaticBoardDrawing } from '../content/boards/schemas';
import type { BoardRecipeInput } from '../content/boards/recipe-schema';
import type { BoardOrigin, LocationBoardRow } from '../content/boards/board-catalogue';
import type { WillZone } from '../knowledge/will-zone';
import { assertNever } from '../utils/assert-never';
import type { GameBoards } from '../world/game-boards';

export type { LocationKey };

export interface CreateBoardContext {
  boardId: string;
  seed: string;
  params?: Record<string, unknown>;
  game: GameBoards;
}

export interface CreatedBoard {
  map: HexMapModel;
  descriptor: BoardDescriptor;
  generation?: Omit<BoardGeneration, 'hash'>;
}

export type MapDefinition = {
  key: LocationKey;
  title: string;
  boardKind: BoardKind;
  dimension: EDimension;
  recipe: BoardRecipeInput;
  create: (ctx: CreateBoardContext) => CreatedBoard;
  staticDrawing?: StaticBoardDrawing;
  entryHexobjectKey?: THexobjectKey;
  willZone: WillZone;
  safeZoneRadius: number;
  fogPolicy?: TFogPolicy;
};

function boardKindOf(origin: BoardOrigin): BoardKind {
  switch (origin) {
    case 'static':
      return 'STATIC';
    case 'generated':
      return 'DUNGEON';
    default:
      return assertNever(origin);
  }
}

function creatorOf({ origin, recipe }: LocationBoardRow): MapDefinition['create'] {
  if (origin === 'static')
    return (ctx) => runBoardPipeline(recipe, { boardId: ctx.boardId, seed: '', game: ctx.game });
  return (ctx) =>
    runBoardPipeline(recipe, {
      boardId: ctx.boardId,
      seed: ctx.seed,
      params: ctx.params,
      game: ctx.game,
    });
}

function definitionOf(key: LocationKey): MapDefinition {
  const row = locationRow(key);
  return {
    key,
    title: row.title,
    boardKind: boardKindOf(row.origin),
    dimension: row.dimension,
    recipe: row.recipe,
    create: creatorOf(row),
    staticDrawing: row.drawing,
    entryHexobjectKey:
      row.recipe.entryObject === undefined ? undefined : contentKey(row.recipe.entryObject),
    willZone: row.willZone,
    safeZoneRadius: 1,
    fogPolicy: fogPolicyOf(row.recipe.fog),
  };
}

export class MapRegistry {
  private static defs: ReadonlyMap<string, MapDefinition> = new Map(
    LOCATION_KEYS.map((key) => [key, definitionOf(key)]),
  );

  static get(key: LocationKey): MapDefinition {
    const definition = this.defs.get(key) ?? definitionOf(key);
    locationDimensionSchema.parse(definition.dimension);
    return definition;
  }
}
