import { fogPolicyOf } from '../board-setup/board-fog-policy';
import { runBoardPipeline, type PipelineBoard } from '../board-setup/pipeline/run-board-pipeline';
import type { BoardRecipeInput } from '../content/boards/recipe-schema';
import type { HeroSight } from './hero-sight';
import type HexMapModel from '../map/models/hex-map-model';
import { locationRow, type LocationKey } from '../registry/location-key';
import { MapRegistry } from '../registry/world-map-registry';
import { assertNever } from '../utils/assert-never';
import { buildServerWorld, type ServerWorld } from './server-world';
import { deserializeWorldDocument } from './static-board-document';
import { GameBoards } from './game-boards';
import type { Presence } from '../aggregates/progress-state';
import { requireArrival } from './board-arrival';
import { heroCellOf, moveHero } from './hero-presence';
import { assertCatalogueConnectors } from '../content/boards/board-connectors';
import type { SavedBoard } from './saved-board';

interface BoardPlace {
  locationKey: LocationKey;
  mapId: string;
  worldSeed: string;
}

export interface RecipeSource extends BoardPlace {
  kind: 'RECIPE';
  recipe: BoardRecipeInput;
  params?: Record<string, unknown>;
  pipelineVersion?: number;
}

export type BoardSource =
  ({ kind: 'STATIC' } & BoardPlace) | RecipeSource | ({ kind: 'STORED' } & SavedBoard);

export interface OpenBoardContext {
  heroId: string;
  sight: HeroSight;
  warn?: (message: string) => void;
  game: GameBoards;
  presence?: Pick<Presence, 'mapId'> | null;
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
  const mapId = sourceMapIdOf(source);
  return withHeroPresent(
    ctx.game.open(mapId, (into) => openInto(source, ctx, into)),
    ctx,
  );
}

function withHeroPresent(world: ServerWorld, ctx: OpenBoardContext): ServerWorld {
  if (ctx.presence?.mapId === world.map.id && !heroCellOf(world))
    moveHero(
      world,
      { id: ctx.heroId, sight: ctx.sight },
      requireArrival(world.returnHex, 'PRESENCE', world),
    );
  return world;
}

function sourceMapIdOf(source: BoardSource): string | null {
  if (source.kind !== 'STORED') return source.mapId;
  const { mapId } = (source.document ?? {}) as { mapId?: unknown };
  return typeof mapId === 'string' ? mapId : null;
}

function registered<T extends { map: HexMapModel }>(game: GameBoards, board: T): T {
  assertCatalogueConnectors(board.map);
  game.tokens.adopt(board.map);
  return board;
}

interface GeneratedBoard extends Pick<PipelineBoard, 'map' | 'border' | 'doorway'> {
  world: ServerWorld;
}

function buildGenerated(source: RecipeSource, game: GameBoards): GeneratedBoard {
  const { locationKey, mapId, worldSeed, recipe, params, pipelineVersion } = source;
  const built = registered(
    game,
    runBoardPipeline(recipe, {
      boardId: mapId,
      mapId: locationKey,
      seed: worldSeed,
      params,
      pipelineVersion,
    }),
  );
  const { background, fog } = recipe;
  const world = buildServerWorld(
    { locationKey, worldSeed, background, fogPolicy: fogPolicyOf(fog) },
    built,
  );
  const { map, border, doorway } = built;
  return { world, map, border, doorway };
}

export function openGeneratedBoard(source: RecipeSource, ctx: OpenBoardContext): GeneratedBoard {
  const board = ctx.game.open(source.mapId, (into) => buildGenerated(source, into));
  withHeroPresent(board.world, ctx);
  return board;
}

function openInto(source: BoardSource, ctx: OpenBoardContext, game: GameBoards): ServerWorld {
  const { sight } = ctx;
  switch (source.kind) {
    case 'STATIC': {
      const { locationKey, mapId, worldSeed } = source;
      const { recipe, fogPolicy, create } = MapRegistry.get(locationKey);
      return buildServerWorld(
        { locationKey, worldSeed, background: recipe.background, fogPolicy },
        registered(game, create({ boardId: mapId, seed: worldSeed })),
      );
    }
    case 'RECIPE':
      return buildGenerated(source, game).world;
    case 'STORED':
      return deserializeWorldDocument(source, { sight, warn: ctx.warn, game });
    default:
      return assertNever(source);
  }
}
