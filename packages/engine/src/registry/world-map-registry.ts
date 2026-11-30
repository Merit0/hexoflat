import { EDimension, locationDimensionSchema } from '../dimensions/dimensions';
import type HexMapModel from '../map/models/hex-map-model';
import type { TFogPolicy } from '../map/models/hex-map-model';
import type { THexobjectKey } from './hexobjects-registry';
import { LOCATION_DIMENSIONS, type LocationKey } from './location-key';
import type { BoardKind } from './board-kind';
import type { BoardDescriptor } from '../boards/board-descriptors';
import { runBoardPipeline } from '../boards/pipeline/run-board-pipeline';
import type { BoardGeneration } from '../boards/pipeline/generation-diagnostics';
import { CAMPING_BOARD } from '../content/boards/static/camping';
import { SILESIA_BOARD } from '../content/boards/static/silesia';
import { SILESIA_NORTH_BOARD } from '../content/boards/static/silesia-north';
import { SILESIA_WEST_BOARD } from '../content/boards/static/silesia-west';
import { SILESIA_EAST_BOARD } from '../content/boards/static/silesia-east';
import { SILESIA_SOUTH_BOARD } from '../content/boards/static/silesia-south';
import {
  CAMPING_RECIPE,
  SILESIA_EAST_RECIPE,
  SILESIA_NORTH_RECIPE,
  SILESIA_RECIPE,
  SILESIA_SOUTH_RECIPE,
  SILESIA_WEST_RECIPE,
} from '../content/boards/recipes';
import { CAVE_MODEL } from '../content/boards/models/cave';
import type { StaticBoardDrawing } from '../content/boards/schemas';
import type { BoardRecipeInput } from '../content/boards/recipe-schema';
import type { WillZone } from '../knowledge/will-zone';

export type { LocationKey };

export interface CreateBoardContext {
  seed: string;
  params?: Record<string, unknown>;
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
  willZone?: WillZone;
  safeZoneRadius?: number;
  fogPolicy?: TFogPolicy;
};

function staticLocation(
  key: LocationKey,
  title: string,
  recipe: BoardRecipeInput,
  drawing: StaticBoardDrawing,
  extra: Partial<MapDefinition> = {},
): MapDefinition {
  return {
    key,
    title,
    boardKind: 'STATIC',
    dimension: recipe.dimension,
    recipe,
    create: () => runBoardPipeline(recipe, { seed: '' }),
    staticDrawing: drawing,
    entryHexobjectKey: recipe.entryObject,
    safeZoneRadius: 1,
    fogPolicy: recipe.fog,
    ...extra,
  };
}

export class MapRegistry {
  private static defs: Record<LocationKey, MapDefinition> = {
    camping: staticLocation('camping', 'Camping', CAMPING_RECIPE, CAMPING_BOARD, {
      willZone: 'free',
    }),
    silesia: staticLocation('silesia', 'Silesia', SILESIA_RECIPE, SILESIA_BOARD),
    'silesia-north': staticLocation(
      'silesia-north',
      'Silesia North',
      SILESIA_NORTH_RECIPE,
      SILESIA_NORTH_BOARD,
    ),
    'silesia-west': staticLocation(
      'silesia-west',
      'Silesia West',
      SILESIA_WEST_RECIPE,
      SILESIA_WEST_BOARD,
    ),
    'silesia-east': staticLocation(
      'silesia-east',
      'Silesia East',
      SILESIA_EAST_RECIPE,
      SILESIA_EAST_BOARD,
    ),
    'silesia-south': staticLocation(
      'silesia-south',
      'Silesia South',
      SILESIA_SOUTH_RECIPE,
      SILESIA_SOUTH_BOARD,
    ),
    cave: {
      key: 'cave',
      title: 'Skeletor Kingdom',
      boardKind: 'DUNGEON',
      dimension: CAVE_MODEL.dimension,
      recipe: CAVE_MODEL,
      create: (ctx) => runBoardPipeline(CAVE_MODEL, { seed: ctx.seed, params: ctx.params }),
      entryHexobjectKey: CAVE_MODEL.entryObject,
      safeZoneRadius: 1,
      fogPolicy: CAVE_MODEL.fog,
    },
  };

  static get(key: LocationKey): MapDefinition {
    const definition = this.defs[key];
    locationDimensionSchema.parse(definition.dimension);
    if (definition.dimension !== LOCATION_DIMENSIONS[key])
      throw new Error(`location:${key}: owner differs from its execution dimension`);
    return definition;
  }
}
