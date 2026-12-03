import { runBoardPipeline } from '../boards/pipeline/run-board-pipeline';
import type { BoardRecipeInput } from '../content/boards/recipe-schema';
import type { HeroSight } from '../map/hero-fog';
import { locationRow, type LocationKey } from '../registry/location-key';
import { MapRegistry } from '../registry/world-map-registry';
import { assertNever } from '../utils/assert-never';
import { buildServerWorld, type ServerWorld } from './server-world';
import { deserializeWorldDocument } from './static-board-document';

interface BoardPlace {
  locationKey: LocationKey;
  mapId: string;
  worldSeed: string;
}

export type BoardSource =
  | ({ kind: 'STATIC' } & BoardPlace)
  | ({
      kind: 'RECIPE';
      recipe: BoardRecipeInput;
      params?: Record<string, unknown>;
      pipelineVersion?: number;
    } & BoardPlace)
  | { kind: 'STORED'; document: unknown; now: number };

export interface OpenBoardContext {
  heroId: string;
  sight: HeroSight;
  warn?: (message: string) => void;
}

export function catalogueBoardSource(
  locationKey: LocationKey,
  mapId: string,
  expeditionSeed: string,
): BoardSource {
  const place = { locationKey, mapId, worldSeed: `${expeditionSeed}:${mapId}` };
  const { origin, recipe } = locationRow(locationKey);
  switch (origin) {
    case 'static':
      return { kind: 'STATIC', ...place };
    case 'generated':
      return { kind: 'RECIPE', ...place, recipe };
    default:
      return assertNever(origin);
  }
}

export function openBoard(source: BoardSource, ctx: OpenBoardContext): ServerWorld {
  const { heroId, sight } = ctx;
  switch (source.kind) {
    case 'STATIC': {
      const { locationKey, mapId, worldSeed } = source;
      const definition = MapRegistry.get(locationKey);
      return buildServerWorld(
        { locationKey, mapId, worldSeed, recipe: definition.recipe, heroId, sight },
        definition.create({ seed: worldSeed }),
      );
    }
    case 'RECIPE': {
      const { locationKey, mapId, worldSeed, recipe, params, pipelineVersion } = source;
      return buildServerWorld(
        { locationKey, mapId, worldSeed, recipe, heroId, sight },
        runBoardPipeline(recipe, { seed: worldSeed, params, pipelineVersion }),
      );
    }
    case 'STORED':
      return deserializeWorldDocument(source.document, { now: source.now, sight, warn: ctx.warn });
    default:
      return assertNever(source);
  }
}

export function createServerWorld(
  locationKey: LocationKey,
  mapId: string,
  expeditionSeed: string,
  heroId: string,
  sight: HeroSight,
): ServerWorld {
  return openBoard(catalogueBoardSource(locationKey, mapId, expeditionSeed), { heroId, sight });
}
