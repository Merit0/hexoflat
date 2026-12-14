import { z } from 'zod';
import { battleStateSchema } from '../battle/battle-state';
import type { BoardDescriptor } from '../boards/board-descriptors';
import { hashStaticDrawing } from '../boards/drawing-hash';
import {
  applyStaticBoardState,
  diffStaticBoard,
  STATIC_WORLD_FORMAT,
  staticBoardStateSchema,
} from '../boards/static-board-state';
import { nextPlaySerial } from '../boards/token-ids';
import { entryPuzzleStateSchema } from '../delves/secret-path';
import { revealHeroSight, type HeroSight } from '../map/hero-fog';
import { canEnter, HERO_ARRIVAL } from '../boards/board-queries';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import HexMapModel, { type ISerializedHexMap } from '../map/models/hex-map-model';
import { LOCATION_KEYS, type LocationKey } from '../registry/location-key';
import { MapRegistry } from '../registry/world-map-registry';
import { engagementSchema } from '../squads/engagement';
import { dropContextSchema } from '../tokens/drop-context';
import { coordinateKey, hexDistance } from '../utils/hex-utils';
import { buildServerWorld, worldDropContext, type ServerWorld } from './server-world';
import { boardOwnerSchema } from './board-owner';
import { GameBoards } from './game-boards';
import { BOARD_WORLD_FORMAT, documentFormatOf } from './world-document-format';
import { SaveDocumentInvalidError, SaveFormatUnsupportedError } from './save-document-error';
import { BoardDocumentError } from '../boards/board-document';
import { readBoardWorld, writeBoardWorld, type BoardWorldDocument } from './board-world-document';
import { returnHexOf } from './hero-presence';

const coordinatesSchema = z.object({
  columnIndex: z.number().int(),
  rowIndex: z.number().int(),
});

export const staticWorldDocumentSchema = z.strictObject({
  format: z.literal(STATIC_WORLD_FORMAT),
  locationKey: z.enum(LOCATION_KEYS),
  mapId: z.string().min(1),
  owner: boardOwnerSchema,
  worldSeed: z.string().min(1),
  dropContext: dropContextSchema,
  heroCoordinates: coordinatesSchema.nullable(),
  engagement: engagementSchema.nullable(),
  battle: battleStateSchema.nullable(),
  entryPuzzle: entryPuzzleStateSchema.optional(),
  questEntrances: z.record(z.string(), z.string().min(1)).optional(),
  board: staticBoardStateSchema,
});
export type StaticWorldDocument = z.infer<typeof staticWorldDocumentSchema>;
export type WorldDocument = StaticWorldDocument | BoardWorldDocument;

export { SaveFormatUnsupportedError } from './save-document-error';

interface DrawnBoard {
  boardId: string;
  schemaVersion: string;
  map: ISerializedHexMap;
  descriptor: BoardDescriptor | null;
}

const DRAWN_BOARD_CACHE_SIZE = 32;
const drawnBoards = new Map<string, DrawnBoard>();

function staticDrawingOf(locationKey: LocationKey) {
  return MapRegistry.get(locationKey).staticDrawing;
}

export function isStaticBoardWorld(world: Pick<ServerWorld, 'locationKey'>): boolean {
  return staticDrawingOf(world.locationKey) !== undefined;
}

function drawnBoardOf(world: Pick<ServerWorld, 'locationKey' | 'mapId' | 'worldSeed'>): DrawnBoard {
  const { locationKey, mapId, worldSeed } = world;
  const definition = MapRegistry.get(locationKey);
  const drawing = definition.staticDrawing;
  if (!drawing) throw new Error(`Location ${locationKey} has no drawing`);
  const schemaVersion = hashStaticDrawing(drawing);
  const key = JSON.stringify([locationKey, mapId, worldSeed, schemaVersion]);
  const cached = drawnBoards.get(key);
  if (cached) return cached;
  const built = buildServerWorld(
    {
      locationKey,
      mapId,
      worldSeed,
      recipe: definition.recipe,
      heroId: 'drawn-board',
      sight: { equip: {} },
    },
    definition.create({ boardId: mapId, seed: worldSeed, game: new GameBoards() }),
  );
  const drawn: DrawnBoard = {
    boardId: drawing.id,
    schemaVersion,
    map: structuredClone(built.map.toJSON()),
    descriptor: built.descriptor,
  };
  if (drawnBoards.size >= DRAWN_BOARD_CACHE_SIZE) {
    const oldest = drawnBoards.keys().next().value;
    if (oldest !== undefined) drawnBoards.delete(oldest);
  }
  drawnBoards.set(key, drawn);
  return drawn;
}

function drawnHashOf(world: Pick<ServerWorld, 'descriptor'>): string | undefined {
  return world.descriptor?.kind === 'STATIC' ? world.descriptor.drawingHash : undefined;
}

export function serializeWorldDocument(world: ServerWorld): WorldDocument {
  if (!isStaticBoardWorld(world)) return writeBoardWorld(world);
  const drawn = drawnBoardOf(world);
  if (drawnHashOf(world) !== drawn.schemaVersion)
    throw new Error(`World ${world.mapId} was built from an older drawing; rebuild it first`);
  const live = world.map.toJSON();
  const nextTokenSerial =
    world.map.tokenIds?.next ??
    nextPlaySerial(
      drawn.boardId,
      live.tiles.flatMap((tile) => (tile.hexobject ? [tile.hexobject.id] : [])),
    );
  return {
    format: STATIC_WORLD_FORMAT,
    locationKey: world.locationKey,
    mapId: world.mapId,
    owner: world.owner,
    worldSeed: world.worldSeed,
    dropContext: worldDropContext(world),
    heroCoordinates: returnHexOf(world),
    engagement: world.engagement,
    battle: world.battle,
    ...(world.entryPuzzle ? { entryPuzzle: world.entryPuzzle } : {}),
    ...(world.questEntrances && Object.keys(world.questEntrances).length
      ? { questEntrances: world.questEntrances }
      : {}),
    board: {
      schemaVersion: drawn.schemaVersion,
      nextTokenSerial,
      ...diffStaticBoard(drawn.map, live),
    },
  };
}

export function requireWorldDocumentFormat(raw: unknown) {
  const format = documentFormatOf(raw);
  if (format === BOARD_WORLD_FORMAT || format === STATIC_WORLD_FORMAT) return format;
  throw new SaveFormatUnsupportedError(format);
}

function standingCell(
  map: HexMapModel,
  at: IHexCoordinates | null,
  sight: HeroSight,
): IHexCoordinates | null {
  if (!at) return null;
  const here = map.tiles.find((tile) => coordinateKey(tile.coordinates) === coordinateKey(at));
  if (canEnter(here, HERO_ARRIVAL, map)) return at;
  const nearest = map.tiles
    .filter((tile) => canEnter(tile, HERO_ARRIVAL, map))
    .sort(
      (a, b) =>
        hexDistance(at, a.coordinates) - hexDistance(at, b.coordinates) ||
        a.coordinates.rowIndex - b.coordinates.rowIndex ||
        a.coordinates.columnIndex - b.coordinates.columnIndex,
    )[0];
  if (!nearest) return at;
  revealHeroSight(map, nearest.coordinates, sight);
  return { ...nearest.coordinates };
}

function loadStaticWorld(
  raw: unknown,
  now: number,
  sight: HeroSight,
  drop: (reason: string) => void,
  game: GameBoards,
): ServerWorld {
  const doc = staticWorldDocumentSchema.parse(raw);
  const drawn = drawnBoardOf(doc);
  const prefix = `${drawn.boardId}:`;
  const foreignId = [
    ...Object.keys(doc.board.removed),
    ...doc.board.tokens.flatMap(({ id, drawn: originalKey }) =>
      originalKey === undefined ? [] : [id],
    ),
  ].find((id) => !id.startsWith(prefix));
  if (foreignId !== undefined) throw new SaveFormatUnsupportedError(foreignId);

  let dropped = false;
  const dropEntry = (reason: string) => {
    dropped = true;
    drop(reason);
  };
  const drawingChanged = doc.board.schemaVersion !== drawn.schemaVersion;
  const json = applyStaticBoardState(drawn.map, doc.board, dropEntry, drawingChanged);
  const map = HexMapModel.fromJSON(json, now, {
    keepUseActions: true,
    tokens: game.tokens,
    tokenIds: { boardId: drawn.boardId, next: doc.board.nextTokenSerial },
  });
  const { dropContext } = doc;
  const { battle, entryPuzzle } = doc;
  const redrawn = drawingChanged || dropped;
  return {
    locationKey: doc.locationKey,
    mapId: doc.mapId,
    owner: doc.owner,
    map,
    descriptor: drawn.descriptor,
    dropContext,
    heroCoordinates: redrawn ? standingCell(map, doc.heroCoordinates, sight) : doc.heroCoordinates,
    worldSeed: doc.worldSeed,
    engagement: doc.engagement,
    battle: battle ? { ...battle, dropContext: battle.dropContext ?? { ...dropContext } } : null,
    ...(entryPuzzle ? { entryPuzzle } : {}),
    questEntrances: { ...doc.questEntrances },
  };
}

export function deserializeWorldDocument(
  raw: unknown,
  options: { now: number; sight: HeroSight; warn?: (message: string) => void; game: GameBoards },
): ServerWorld {
  const { game } = options;
  const format = requireWorldDocumentFormat(raw);
  try {
    if (format === BOARD_WORLD_FORMAT) return readBoardWorld(raw, options.now, game);
    const { mapId, locationKey } = raw as { mapId?: unknown; locationKey?: unknown };
    return loadStaticWorld(
      raw,
      options.now,
      options.sight,
      (reason) =>
        options.warn?.(`World ${String(mapId)} (${String(locationKey)}) dropped ${reason}`),
      game,
    );
  } catch (error) {
    if (error instanceof z.ZodError || error instanceof BoardDocumentError)
      throw new SaveDocumentInvalidError(format, error);
    throw error;
  }
}
