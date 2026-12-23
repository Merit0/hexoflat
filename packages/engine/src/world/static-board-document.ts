import { z } from 'zod';
import type { THexobject } from '../abstraction/hexobject-abstraction';
import { hashStaticDrawing } from '../board-setup/drawing-hash';
import { canEnter, HERO_ARRIVAL } from './cell-entry';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type HexMapModel from '../map/models/hex-map-model';
import { LOCATION_KEYS, type LocationKey } from '../registry/location-key';
import { MapRegistry } from '../registry/world-map-registry';
import { engagementSchema } from '../squads/engagement';
import { dropContextSchema } from '../tokens/drop-context';
import { hexDistance } from '../utils/hex-utils';
import { buildServerWorld, worldDropContext, type ServerWorld } from './server-world';
import { boardOwnerSchema } from './board-owner';
import { explorerOf, type GameBoards } from './game-boards';
import { cellsInSight, type HeroSight } from './hero-sight';
import { BOARD_WORLD_FORMAT, documentFormatOf, STATIC_WORLD_FORMAT } from './world-document-format';
import { readSaveDocument, SaveFormatUnsupportedError } from './save-document-error';
import { BoardDocumentError } from '../boards/board-document';
import { readBoardWorld, writeBoardWorld, type BoardWorldDocument } from './board-world-document';
import { heroToolActor, isHeroToken } from './hero-presence';
import { assertCatalogueConnectors } from '../content/boards/board-connectors';
import { restoreStacks, type SavedStack } from './restore-placement';
import { refuseMissingCell, restoreExplored, type SavedBoard } from './saved-board';
import { boardCellsWithTokens, tokensOnBoard } from './token-commands';
import { restoreActorTool } from './tool-ring';
import { ownsToken } from '../tools/hero-tools';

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
  returnHex: coordinatesSchema.nullable(),
  engagement: engagementSchema.nullable(),
  questEntrances: z.record(z.string(), z.string().min(1)).optional(),
  drawingHash: z.string().min(1),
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
  const drawingHash = hashStaticDrawing(drawing);
  if (drawnHashOf(world) !== drawingHash)
    throw new Error(`World ${world.map.id} was built from an older drawing; rebuild it first`);
  return {
    format: STATIC_WORLD_FORMAT,
    locationKey: world.locationKey,
    mapId: world.map.id,
    owner: world.owner,
    worldSeed: world.worldSeed,
    dropContext: worldDropContext(world),
    returnHex: world.returnHex,
    engagement: world.engagement,
    ...(world.questEntrances && Object.keys(world.questEntrances).length
      ? { questEntrances: world.questEntrances }
      : {}),
    drawingHash,
  };
}

export function requireWorldDocumentFormat(raw: unknown) {
  const format = documentFormatOf(raw);
  if (format === BOARD_WORLD_FORMAT || format === STATIC_WORLD_FORMAT) return format;
  throw new SaveFormatUnsupportedError(format);
}

function standingCell(map: HexMapModel, at: IHexCoordinates): IHexCoordinates {
  const board = boardCellsWithTokens(map);
  if (canEnter(map.tileAt(at), HERO_ARRIVAL, board)) return at;
  const nearest = map.cells
    .filter((tile) => canEnter(tile, HERO_ARRIVAL, board))
    .sort(
      (a, b) =>
        hexDistance(at, a.coordinates) - hexDistance(at, b.coordinates) ||
        a.coordinates.rowIndex - b.coordinates.rowIndex ||
        a.coordinates.columnIndex - b.coordinates.columnIndex,
    )[0];
  return nearest ? { ...nearest.coordinates } : at;
}

interface LoadOptions {
  sight: HeroSight;
  warn?: (message: string) => void;
  game: GameBoards;
}

function stacksWith(
  stacks: readonly SavedStack[],
  keep: (token: THexobject) => boolean,
): SavedStack[] {
  return stacks
    .map(({ at, tokens }) => ({ at, tokens: tokens.filter(keep) }))
    .filter(({ tokens }) => tokens.length > 0);
}

function restoreOnNewDrawing(
  map: HexMapModel,
  { stacks, explored }: SavedBoard,
  sight: HeroSight,
  drop: (reason: string) => void,
): void {
  restoreExplored(map, explored, drop);
  const objects = stacksWith(stacks, (token) => !isHeroToken(token));
  restoreStacks(map, objects, drop);
  for (const { at: savedAt, tokens: heroes } of stacksWith(stacks, isHeroToken)) {
    const at = standingCell(map, savedAt);
    restoreStacks(map, [{ at, tokens: heroes }], drop);
    explorerOf(map).reveal(cellsInSight(map, at, sight), 'arrival');
  }
}

function restoreOnSameDrawing(map: HexMapModel, { stacks, explored }: SavedBoard): void {
  restoreExplored(map, explored, refuseMissingCell);
  restoreStacks(map, stacks, refuseMissingCell);
}

function loadStaticWorld(
  saved: SavedBoard,
  { sight, game }: LoadOptions,
  drop: (reason: string) => void,
): ServerWorld {
  const doc = staticWorldDocumentSchema.parse(saved.document);
  const { locationKey, mapId, worldSeed, owner, dropContext, engagement, returnHex } = doc;
  const definition = MapRegistry.get(locationKey);
  const drawing = definition.staticDrawing;
  if (!drawing) throw new BoardDocumentError('missing static drawing');
  const drawingChanged = doc.drawingHash !== hashStaticDrawing(drawing);
  const created = definition.create({ boardId: mapId, seed: worldSeed });
  game.tokens.adopt(created.map);
  const { recipe, fogPolicy } = definition;
  const { map, background, descriptor } = buildServerWorld(
    { locationKey, worldSeed, sight: { equip: {} }, background: recipe.background, fogPolicy },
    created,
  );
  if (drawingChanged) restoreOnNewDrawing(map, saved, sight, drop);
  else restoreOnSameDrawing(map, saved);
  return {
    locationKey,
    owner,
    map,
    background,
    descriptor,
    dropContext,
    returnHex: drawingChanged && returnHex ? standingCell(map, returnHex) : returnHex,
    worldSeed,
    engagement,
    questEntrances: { ...doc.questEntrances },
  };
}

function withActorTools(world: ServerWorld, tools: readonly SavedStack[]): ServerWorld {
  for (const hero of tokensOnBoard(world.map).filter(isHeroToken))
    restoreActorTool(world.map, heroToolActor(hero.id), tools);
  return world;
}

function withKnownConnectors(world: ServerWorld): ServerWorld {
  assertCatalogueConnectors(world.map);
  return world;
}

export function deserializeWorldDocument(saved: SavedBoard, options: LoadOptions): ServerWorld {
  const { document } = saved;
  const format = requireWorldDocumentFormat(document);
  const heroes = saved.stacks.flatMap(({ tokens }) => tokens.filter(isHeroToken));
  const isOwned = (token: THexobject) => heroes.some(({ id }) => ownsToken(id, token));
  const tools = stacksWith(saved.stacks, isOwned);
  const board = { ...saved, stacks: stacksWith(saved.stacks, (token) => !isOwned(token)) };
  return readSaveDocument(format, () => {
    if (format === BOARD_WORLD_FORMAT)
      return withActorTools(withKnownConnectors(readBoardWorld(board, options.game)), tools);
    const { mapId, locationKey } = document as { mapId?: unknown; locationKey?: unknown };
    const drop = (reason: string) =>
      options.warn?.(`World ${String(mapId)} (${String(locationKey)}) dropped ${reason}`);
    return withActorTools(withKnownConnectors(loadStaticWorld(board, options, drop)), tools);
  });
}
