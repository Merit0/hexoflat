import { fogPolicyOf } from '../board-setup/board-fog-policy';
import type { EDimension } from '../dimensions/dimensions';
import { locationDimensionSchema } from '../dimensions/dimensions';
import type HexMapModel from '../map/models/hex-map-model';
import type { TFogPolicy } from '../map/models/hex-map-model';
import type { THexobjectKey } from './hexobjects-registry';
import { LOCATION_KEYS, locationRow, type LocationKey } from './location-key';
import type { BoardKind } from './board-kind';
import type { BoardDescriptor } from '../boards/board-descriptors';
import { runBoardPipeline } from '../board-setup/pipeline/run-board-pipeline';
import type { BoardGeneration } from '../board-setup/pipeline/generation-diagnostics';
import type { StaticBoardDrawing } from '../content/boards/schemas';
import type { BoardRecipeInput } from '../content/boards/recipe-schema';
import type { BoardOrigin, LocationBoardRow } from '../content/boards/board-catalogue';
import type { WillZone } from '../knowledge/will-zone';
import { assertNever } from '../utils/assert-never';

export type { LocationKey };

export interface CreateBoardContext {
  boardId: string;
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

function creatorOf(
  mapId: LocationKey,
  { origin, recipe }: LocationBoardRow,
): MapDefinition['create'] {
  if (origin === 'static')
    return ({ boardId }) => runBoardPipeline(recipe, { boardId, mapId, seed: '' });
  return (ctx) => runBoardPipeline(recipe, { ...ctx, mapId });
}

function definitionOf(key: LocationKey): MapDefinition {
  const row = locationRow(key);
  return {
    key,
    title: row.title,
    boardKind: boardKindOf(row.origin),
    dimension: row.dimension,
    recipe: row.recipe,
    create: creatorOf(key, row),
    staticDrawing: row.drawing,
    entryHexobjectKey: row.entryObject,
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
