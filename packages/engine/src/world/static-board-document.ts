import { z } from 'zod';
import { hashStaticDrawing } from '../board-setup/drawing-hash';
import {
  applyStaticBoardState,
  staticBoardChangesOf,
  STATIC_WORLD_FORMAT,
  staticBoardStateSchema,
} from '../boards/static-board-state';
import { entryPuzzleStateSchema } from '../delves/secret-path';
import { revealHeroSight, type HeroSight } from '../map/hero-fog';
import { canEnter, HERO_ARRIVAL } from '../boards/board-queries';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type HexMapModel from '../map/models/hex-map-model';
import { LOCATION_KEYS, type LocationKey } from '../registry/location-key';
import { MapRegistry } from '../registry/world-map-registry';
import { engagementSchema } from '../squads/engagement';
import { dropContextSchema } from '../tokens/drop-context';
import { coordinateKey, hexDistance } from '../utils/hex-utils';
import { buildServerWorld, worldDropContext, type ServerWorld } from './server-world';
import { boardOwnerSchema } from './board-owner';
import type { GameBoards } from './game-boards';
import { BOARD_WORLD_FORMAT, documentFormatOf } from './world-document-format';
import { readSaveDocument, SaveFormatUnsupportedError } from './save-document-error';
import { BoardDocumentError } from '../boards/board-document';
import { readBoardWorld, writeBoardWorld, type BoardWorldDocument } from './board-world-document';
import { returnHexOf } from './hero-presence';
import { assertCatalogueConnectors } from '../content/boards/board-connectors';
import { restoreStacks, type SavedStack } from './restore-placement';
import { boardCellsWithTokens } from './token-commands';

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
  entryPuzzle: entryPuzzleStateSchema.optional(),
  questEntrances: z.record(z.string(), z.string().min(1)).optional(),
  board: staticBoardStateSchema,
});
export type StaticWorldDocument = z.infer<typeof staticWorldDocumentSchema>;
export type WorldDocument = StaticWorldDocument | BoardWorldDocument;

export { SaveFormatUnsupportedError } from './save-document-error';

function staticDrawingOf(locationKey: LocationKey) {
  return MapRegistry.get(locationKey).staticDrawing;
}

export function isStaticBoardWorld(world: Pick<ServerWorld, 'locationKey'>): boolean {
  return staticDrawingOf(world.locationKey) !== undefined;
}

function drawnHashOf(world: Pick<ServerWorld, 'descriptor'>): string | undefined {
  return world.descriptor?.kind === 'STATIC' ? world.descriptor.drawingHash : undefined;
}

export function serializeWorldDocument(world: ServerWorld): WorldDocument {
  const drawing = staticDrawingOf(world.locationKey);
  if (!drawing) return writeBoardWorld(world);
  const schemaVersion = hashStaticDrawing(drawing);
  if (drawnHashOf(world) !== schemaVersion)
    throw new Error(`World ${world.map.id} was built from an older drawing; rebuild it first`);
  return {
    format: STATIC_WORLD_FORMAT,
    locationKey: world.locationKey,
    mapId: world.map.id,
    owner: world.owner,
    worldSeed: world.worldSeed,
    dropContext: worldDropContext(world),
    heroCoordinates: returnHexOf(world),
    engagement: world.engagement,
    ...(world.entryPuzzle ? { entryPuzzle: world.entryPuzzle } : {}),
    ...(world.questEntrances && Object.keys(world.questEntrances).length
      ? { questEntrances: world.questEntrances }
      : {}),
    board: {
      schemaVersion,
      ...staticBoardChangesOf(world.map),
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
  const here = map.cells.find((tile) => coordinateKey(tile.coordinates) === coordinateKey(at));
  const board = boardCellsWithTokens(map);
  if (canEnter(here, HERO_ARRIVAL, board)) return at;
  const nearest = map.cells
    .filter((tile) => canEnter(tile, HERO_ARRIVAL, board))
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
  sight: HeroSight,
  drop: (reason: string) => void,
  game: GameBoards,
  stacks: readonly SavedStack[],
): ServerWorld {
  const doc = staticWorldDocumentSchema.parse(raw);
  const { locationKey, mapId, worldSeed } = doc;
  const definition = MapRegistry.get(locationKey);
  const drawing = definition.staticDrawing;
  if (!drawing) throw new BoardDocumentError('missing static drawing');
  const drawingChanged = doc.board.schemaVersion !== hashStaticDrawing(drawing);
  const created = definition.create({ boardId: mapId, seed: worldSeed });
  game.tokens.adopt(created.map);
  const { map, descriptor } = buildServerWorld(
    {
      locationKey,
      worldSeed,
      sight: { equip: {} },
    },
    created,
  );
  const dropMissing = (reason: string) => {
    if (!drawingChanged) throw new BoardDocumentError(reason);
    drop(reason);
  };
  applyStaticBoardState(map, doc.board, dropMissing);
  restoreStacks(map, stacks, dropMissing);
  const { dropContext } = doc;
  const { entryPuzzle } = doc;
  return {
    locationKey: doc.locationKey,
    owner: doc.owner,
    map,
    descriptor,
    dropContext,
    heroCoordinates: drawingChanged
      ? standingCell(map, doc.heroCoordinates, sight)
      : doc.heroCoordinates,
    worldSeed: doc.worldSeed,
    engagement: doc.engagement,
    ...(entryPuzzle ? { entryPuzzle } : {}),
    questEntrances: { ...doc.questEntrances },
  };
}

function withKnownConnectors(world: ServerWorld): ServerWorld {
  assertCatalogueConnectors(world.map);
  return world;
}

export function deserializeWorldDocument(
  raw: unknown,
  options: {
    sight: HeroSight;
    warn?: (message: string) => void;
    game: GameBoards;
    stacks?: readonly SavedStack[];
  },
): ServerWorld {
  const { game, stacks = [] } = options;
  const format = requireWorldDocumentFormat(raw);
  return readSaveDocument(format, () => {
    if (format === BOARD_WORLD_FORMAT)
      return withKnownConnectors(readBoardWorld(raw, game, stacks));
    const { mapId, locationKey } = raw as { mapId?: unknown; locationKey?: unknown };
    const drop = (reason: string) =>
      options.warn?.(`World ${String(mapId)} (${String(locationKey)}) dropped ${reason}`);
    return withKnownConnectors(loadStaticWorld(raw, options.sight, drop, game, stacks));
  });
}
