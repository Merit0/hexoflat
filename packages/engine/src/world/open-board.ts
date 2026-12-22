import { runBoardPipeline } from '../board-setup/pipeline/run-board-pipeline';
import type { BoardRecipeInput } from '../content/boards/recipe-schema';
import type { HeroSight } from '../map/hero-fog';
import type HexMapModel from '../map/models/hex-map-model';
import { locationRow, type LocationKey } from '../registry/location-key';
import { MapRegistry } from '../registry/world-map-registry';
import { assertNever } from '../utils/assert-never';
import { buildServerWorld, type ServerWorld } from './server-world';
import { deserializeWorldDocument } from './static-board-document';
import { GameBoards } from './game-boards';
import type { Presence } from '../aggregates/progress-state';
import { standHeroAt } from './hero-presence';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { coordinateKey } from '../utils/hex-utils';
import { boardJsonOf, type BoardDocument } from '../boards/board-document';

import { boardFromJson } from './game-boards';
import { assertCatalogueConnectors } from '../content/boards/board-connectors';
import type { SavedStack } from './restore-placement';
import { readSaveDocument } from './save-document-error';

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
  | { kind: 'STORED'; document: unknown; stacks?: readonly SavedStack[] }
  | VisitSource;

type VisitSource = BoardPlace & { kind: 'VISIT'; board: BoardDocument };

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

export function openBoard(source: VisitSource, ctx: Pick<OpenBoardContext, 'game'>): ServerWorld;
export function openBoard(source: BoardSource, ctx: OpenBoardContext): ServerWorld;
export function openBoard(
  source: BoardSource,
  ctx: Pick<OpenBoardContext, 'game'> | OpenBoardContext,
): ServerWorld {
  const { game } = ctx;
  if (source.kind === 'VISIT') return openVisitBoard(source, game);
  if (!('heroId' in ctx)) throw new Error(`openBoard ${source.kind} needs a hero context`);
  const mapId = sourceMapIdOf(source);
  const world = game.open(mapId, (into) => openInto(source, ctx, into));
  if (ctx.presence?.mapId === world.map.id)
    standHeroAt(world, presenceCellOf(source, world, ctx.presence.coordinates));
  return world;
}

const keyOf = (at: IHexCoordinates | null | undefined) => (at ? coordinateKey(at) : null);

function presenceCellOf(
  source: Exclude<BoardSource, VisitSource>,
  world: ServerWorld,
  at: IHexCoordinates | undefined,
): IHexCoordinates | null {
  if (source.kind !== 'STORED' || !at) return world.heroCoordinates;
  const { heroCoordinates } = (source.document ?? {}) as { heroCoordinates?: IHexCoordinates };
  return keyOf(heroCoordinates) === keyOf(world.heroCoordinates) ? at : world.heroCoordinates;
}

function sourceMapIdOf(source: Exclude<BoardSource, VisitSource>): string | null {
  if (source.kind !== 'STORED') return source.mapId;
  const { mapId } = (source.document ?? {}) as { mapId?: unknown };
  return typeof mapId === 'string' ? mapId : null;
}

function registered<T extends { map: HexMapModel }>(game: GameBoards, board: T): T {
  assertCatalogueConnectors(board.map);
  game.tokens.adopt(board.map);
  return board;
}

function openInto(
  source: Exclude<BoardSource, VisitSource>,
  ctx: OpenBoardContext,
  game: GameBoards,
): ServerWorld {
  const { sight } = ctx;
  switch (source.kind) {
    case 'STATIC': {
      const { locationKey, mapId, worldSeed } = source;
      return buildServerWorld(
        { locationKey, worldSeed, sight },
        registered(game, MapRegistry.get(locationKey).create({ boardId: mapId, seed: worldSeed })),
      );
    }
    case 'RECIPE': {
      const { locationKey, mapId, worldSeed, recipe, params, pipelineVersion } = source;
      return buildServerWorld(
        { locationKey, worldSeed, sight },
        registered(
          game,
          runBoardPipeline(recipe, { boardId: mapId, seed: worldSeed, params, pipelineVersion }),
        ),
      );
    }
    case 'STORED':
      return deserializeWorldDocument(source.document, {
        sight,
        warn: ctx.warn,
        game,
        stacks: source.stacks,
      });
    default:
      return assertNever(source);
  }
}

function openVisitBoard(source: VisitSource, game: GameBoards): ServerWorld {
  const { locationKey, mapId, worldSeed, board } = source;
  return readSaveDocument('visit board', () =>
    game.open(mapId, (into) => {
      const map = boardFromJson(boardJsonOf(board), { id: mapId, mapId: locationKey }, into.tokens);
      assertCatalogueConnectors(map);
      return {
        locationKey,
        worldSeed,
        owner: 'VISIT',
        descriptor: null,
        map,
        heroCoordinates: null,
        engagement: null,
      };
    }),
  );
}
