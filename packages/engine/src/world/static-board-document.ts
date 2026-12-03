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
import { drawnTokenId, nextPlaySerial } from '../boards/token-ids';
import { entryPuzzleStateSchema } from '../delves/secret-path';
import { revealHeroSight, type HeroSight } from '../map/hero-fog';
import { canEnter, HERO_ARRIVAL } from '../boards/board-queries';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import HexMapModel, { type ISerializedHexMap } from '../map/models/hex-map-model';
import { restoreQuestEntrances } from '../quests/quest-map-state';
import { locationDropContext } from '../registry/location-drop-context';
import { LOCATION_KEYS, type LocationKey } from '../registry/location-key';
import { MapRegistry } from '../registry/world-map-registry';
import { engagementSchema } from '../squads/engagement';
import { dropContextSchema } from '../tokens/drop-context';
import { coordinateKey, hexDistance } from '../utils/hex-utils';
import {
  buildServerWorld,
  deserializeWorld,
  serializeWorld,
  worldDropContext,
  type SerializedWorld,
  type ServerWorld,
} from './server-world';
import { boardOwnerOf, boardOwnerSchema } from './board-owner';

const coordinatesSchema = z.object({
  columnIndex: z.number().int(),
  rowIndex: z.number().int(),
});

export const staticWorldDocumentSchema = z.strictObject({
  format: z.literal(STATIC_WORLD_FORMAT),
  locationKey: z.enum(LOCATION_KEYS),
  mapId: z.string().min(1),
  owner: boardOwnerSchema.optional(),
  worldSeed: z.string().min(1),
  dropContext: dropContextSchema.optional(),
  heroCoordinates: coordinatesSchema.nullable(),
  engagement: z.unknown().optional(),
  battle: z.unknown().optional(),
  entryPuzzle: z.unknown().optional(),
  questEntrances: z.record(z.string(), z.string().min(1)).optional(),
  board: staticBoardStateSchema,
});
export type StaticWorldDocument = z.infer<typeof staticWorldDocumentSchema>;
export type WorldDocument = StaticWorldDocument | SerializedWorld;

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
    definition.create({ seed: worldSeed }),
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
  if (!isStaticBoardWorld(world)) return serializeWorld(world);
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
    heroCoordinates: world.heroCoordinates,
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

function isStaticWorldDocument(raw: unknown): boolean {
  return (
    typeof raw === 'object' &&
    raw !== null &&
    (raw as { format?: unknown }).format === STATIC_WORLD_FORMAT
  );
}

function standingCell(
  map: HexMapModel,
  at: IHexCoordinates | null,
  sight: HeroSight,
): IHexCoordinates | null {
  if (!at) return null;
  const here = map.tiles.find((tile) => coordinateKey(tile.coordinates) === coordinateKey(at));
  if (canEnter(here, HERO_ARRIVAL)) return at;
  const nearest = map.tiles
    .filter((tile) => canEnter(tile, HERO_ARRIVAL))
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

function readPart<T>(
  schema: z.ZodType<T>,
  value: unknown,
  label: string,
  drop: (reason: string) => void,
): T | null {
  if (value === undefined || value === null) return null;
  const parsed = schema.safeParse(value);
  if (parsed.success) return parsed.data;
  drop(`${label}: unreadable`);
  return null;
}

function loadStaticWorld(
  raw: unknown,
  now: number,
  sight: HeroSight,
  drop: (reason: string) => void,
): ServerWorld {
  const doc = staticWorldDocumentSchema.parse(raw);
  const drawn = drawnBoardOf(doc);
  const dropped: string[] = [];
  const dropEntry = (reason: string) => {
    dropped.push(reason);
    drop(reason);
  };
  const json = applyStaticBoardState(drawn.map, doc.board, dropEntry);
  const map = HexMapModel.fromJSON(json, now, {
    keepUseActions: true,
    tokenIds: { boardId: drawn.boardId, next: doc.board.nextTokenSerial },
  });
  const dropContext = doc.dropContext ?? locationDropContext(doc.locationKey, drawn.descriptor);
  const battle = readPart(battleStateSchema, doc.battle, 'battle', dropEntry);
  const entryPuzzle = readPart(entryPuzzleStateSchema, doc.entryPuzzle, 'entry puzzle', dropEntry);
  const redrawn = doc.board.schemaVersion !== drawn.schemaVersion || dropped.length > 0;
  return {
    locationKey: doc.locationKey,
    mapId: doc.mapId,
    owner: doc.owner ?? boardOwnerOf(drawn.descriptor, doc.locationKey),
    map,
    descriptor: drawn.descriptor,
    dropContext,
    heroCoordinates: redrawn ? standingCell(map, doc.heroCoordinates, sight) : doc.heroCoordinates,
    worldSeed: doc.worldSeed,
    engagement: readPart(engagementSchema, doc.engagement, 'engagement', dropEntry),
    battle: battle ? { ...battle, dropContext: battle.dropContext ?? { ...dropContext } } : null,
    ...(entryPuzzle ? { entryPuzzle } : {}),
    questEntrances: restoreQuestEntrances(json, map, doc.questEntrances),
  };
}

function adoptDrawnTokenIds(world: ServerWorld): void {
  if (!isStaticBoardWorld(world)) return;
  const drawn = drawnBoardOf(world);
  if (drawnHashOf(world) !== drawn.schemaVersion) return;
  const drawnKeys = new Map(
    drawn.map.tiles.flatMap((tile) =>
      tile.hexobject ? [[coordinateKey(tile.coordinates!), tile.hexobject.hexobjectKey]] : [],
    ),
  );
  for (const tile of world.map.tiles) {
    const object = tile.hexobject;
    const at = coordinateKey(tile.coordinates);
    if (!object || drawnKeys.get(at) !== object.hexobjectKey) continue;
    if (object.id === `${at}:${object.hexobjectKey}`)
      object.id = drawnTokenId(drawn.boardId, tile.coordinates);
  }
}

export function deserializeWorldDocument(
  raw: unknown,
  options: { now: number; sight: HeroSight; warn?: (message: string) => void },
): ServerWorld {
  if (!isStaticWorldDocument(raw)) {
    const world = deserializeWorld(raw, options.now);
    adoptDrawnTokenIds(world);
    return world;
  }
  const { mapId, locationKey } = raw as { mapId?: unknown; locationKey?: unknown };
  return loadStaticWorld(raw, options.now, options.sight, (reason) =>
    options.warn?.(`World ${String(mapId)} (${String(locationKey)}) dropped ${reason}`),
  );
}
