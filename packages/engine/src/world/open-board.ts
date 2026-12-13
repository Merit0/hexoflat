import {
  battlefieldOf,
  openBattleMap,
  newBattlefieldGame,
  type BattleBoardSource,
  type Battlefield,
} from '../battle/battlefield';
import { runBoardPipeline } from '../boards/pipeline/run-board-pipeline';
import type { BoardRecipeInput } from '../content/boards/recipe-schema';
import type { HeroSight } from '../map/hero-fog';
import { locationRow, type LocationKey } from '../registry/location-key';
import { MapRegistry } from '../registry/world-map-registry';
import { assertNever } from '../utils/assert-never';
import { buildServerWorld, type ServerWorld } from './server-world';
import { deserializeWorldDocument } from './static-board-document';
import { GameBoards } from './game-boards';
import type { Presence } from '../aggregates/progress-state';
import { liftHero, placeHeroOn, standHeroAt } from './hero-presence';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { coordinateKey } from '../utils/hex-utils';
import { boardJsonOf, type BoardDocument } from '../boards/board-document';
import HexMapModel from '../map/models/hex-map-model';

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
  | { kind: 'STORED'; document: unknown; now: number }
  | VisitSource
  | BattleSource;

type BattleSource = BattleBoardSource & { locationKey: LocationKey };
type VisitSource = BoardPlace & { kind: 'VISIT'; board: BoardDocument; nextTokenSerial: number };

export interface OpenBoardContext {
  heroId: string;
  sight: HeroSight;
  warn?: (message: string) => void;
  game: GameBoards;
  presence?: (Pick<Presence, 'mapId'> & { coordinates?: IHexCoordinates }) | null;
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

export function openBoard(
  source: BattleSource | VisitSource,
  ctx: Pick<OpenBoardContext, 'game'>,
): ServerWorld;
export function openBoard(source: BoardSource, ctx: OpenBoardContext): ServerWorld;
export function openBoard(
  source: BoardSource,
  ctx: Pick<OpenBoardContext, 'game'> | OpenBoardContext,
): ServerWorld {
  const { game } = ctx;
  switch (source.kind) {
    case 'BATTLE':
      return openBattleBoard(source, game);
    case 'VISIT':
      return openVisitBoard(source, game);
  }
  if (!('heroId' in ctx)) throw new Error(`openBoard ${source.kind} needs a hero context`);
  const { heroId } = ctx;
  const mapId = sourceMapIdOf(source);
  const held = mapId === null ? null : game.boardOf(mapId);
  const carried = held
    ? liftHero({ mapId: mapId!, map: held, heroCoordinates: null }, heroId)
    : null;
  const world = game.open(mapId, (into) => openInto(source, ctx, into));
  if (carried) placeHeroOn(world, carried);
  else if (ctx.presence?.mapId === world.mapId)
    standHeroAt(world, heroId, presenceCellOf(source, world, ctx.presence.coordinates));
  return world;
}

const keyOf = (at: IHexCoordinates | null | undefined) => (at ? coordinateKey(at) : null);

function presenceCellOf(
  source: Exclude<BoardSource, BattleSource | VisitSource>,
  world: ServerWorld,
  at: IHexCoordinates | undefined,
): IHexCoordinates | null {
  if (source.kind !== 'STORED' || !at) return world.heroCoordinates;
  const { heroCoordinates } = (source.document ?? {}) as { heroCoordinates?: IHexCoordinates };
  return keyOf(heroCoordinates) === keyOf(world.heroCoordinates) ? at : world.heroCoordinates;
}

function sourceMapIdOf(source: Exclude<BoardSource, BattleSource | VisitSource>): string | null {
  if (source.kind !== 'STORED') return source.mapId;
  const { mapId } = (source.document ?? {}) as { mapId?: unknown };
  return typeof mapId === 'string' ? mapId : null;
}

function openInto(
  source: Exclude<BoardSource, BattleSource | VisitSource>,
  ctx: OpenBoardContext,
  game: GameBoards,
): ServerWorld {
  const { heroId, sight } = ctx;
  switch (source.kind) {
    case 'STATIC': {
      const { locationKey, mapId, worldSeed } = source;
      const definition = MapRegistry.get(locationKey);
      return buildServerWorld(
        { locationKey, mapId, worldSeed, recipe: definition.recipe, heroId, sight },
        definition.create({ boardId: mapId, seed: worldSeed, game }),
      );
    }
    case 'RECIPE': {
      const { locationKey, mapId, worldSeed, recipe, params, pipelineVersion } = source;
      return buildServerWorld(
        { locationKey, mapId, worldSeed, recipe, heroId, sight },
        runBoardPipeline(recipe, {
          boardId: mapId,
          seed: worldSeed,
          params,
          pipelineVersion,
          game,
        }),
      );
    }
    case 'STORED':
      return deserializeWorldDocument(source.document, {
        now: source.now,
        sight,
        warn: ctx.warn,
        game,
      });
    default:
      return assertNever(source);
  }
}

function openVisitBoard(source: VisitSource, game: GameBoards): ServerWorld {
  const { locationKey, mapId, worldSeed, board, nextTokenSerial } = source;
  return game.open(mapId, (into) => ({
    locationKey,
    mapId,
    worldSeed,
    owner: 'VISIT',
    descriptor: null,
    map: HexMapModel.fromJSON(boardJsonOf(board), 0, {
      keepUseActions: true,
      tokens: into.tokens,
      tokenIds: { boardId: mapId, next: nextTokenSerial },
    }),
    heroCoordinates: null,
    engagement: null,
    battle: null,
  }));
}

function openBattleBoard(source: BattleSource, game: GameBoards): ServerWorld {
  const { locationKey, seed } = source;
  const { map, mapId, descriptor } = openBattleMap(source, game);
  return {
    locationKey,
    mapId,
    owner: 'BATTLE',
    map,
    descriptor,
    heroCoordinates: null,
    worldSeed: seed,
    engagement: null,
    battle: null,
  };
}

export function openBattlefieldBoard(
  locationKey: LocationKey,
  source: BattleBoardSource,
): Battlefield {
  const board = openBoard({ ...source, locationKey }, { game: newBattlefieldGame() });
  return battlefieldOf(board, source.biome, source.seed);
}

export function createServerWorld(
  locationKey: LocationKey,
  mapId: string,
  expeditionSeed: string,
  heroId: string,
  sight: HeroSight,
  game: GameBoards,
): ServerWorld {
  return openBoard(catalogueBoardSource(locationKey, mapId, expeditionSeed), {
    heroId,
    sight,
    game,
    presence: { mapId },
  });
}
