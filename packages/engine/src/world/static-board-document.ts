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
import { coordinateKey, hexDistance } from '../utils/hex-utils';
import { buildServerWorld, worldDropContext, type ServerWorld } from './server-world';
import { boardOwnerSchema } from './board-owner';
import { explorerOf, type GameBoards } from './game-boards';
import { cellsInSight, type HeroSight } from './hero-sight';
import { BOARD_WORLD_FORMAT, documentFormatOf, STATIC_WORLD_FORMAT } from './world-document-format';
import { readSaveDocument, SaveFormatUnsupportedError } from './save-document-error';
import { BoardDocumentError } from '../boards/board-document';
import { readBoardWorld, writeBoardWorld, type BoardWorldDocument } from './board-world-document';
import { isHeroToken } from './hero-presence';
import { assertCatalogueConnectors } from '../content/boards/board-connectors';
import { restoreStacks, type SavedStack } from './restore-placement';
import { refuseMissingCell, restoreExplored, type SavedBoard } from './saved-board';
import { boardCellsWithTokens } from './token-commands';
import { adoptDrawnChanges, cellsBlockedByDrawing, refuseSavedDrawnIds } from './token-layout';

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

type BlockedCells = ReadonlySet<string>;

function standingCell(
  map: HexMapModel,
  at: IHexCoordinates,
  blocked: BlockedCells,
): IHexCoordinates {
  const board = boardCellsWithTokens(map);
  const open = map.cells.filter(
    (tile) => canEnter(tile, HERO_ARRIVAL, board) && !blocked.has(coordinateKey(tile.coordinates)),
  );
  const nearest = open.sort(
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
    .map((stack) => ({ ...stack, tokens: stack.tokens.filter(keep) }))
    .filter(({ tokens }) => tokens.length > 0);
}

interface RestoreContext {
  readonly sight: HeroSight;
  readonly blocked: BlockedCells;
  readonly onMissingCell: (reason: string) => void;
}

function restoreMovedHeroes(
  map: HexMapModel,
  stacks: readonly SavedStack[],
  { sight, blocked, onMissingCell }: RestoreContext,
): void {
  for (const { at: savedAt, tokens: heroes } of stacksWith(stacks, isHeroToken)) {
    const at = standingCell(map, savedAt, blocked);
    restoreStacks(map, [{ at, tokens: heroes }], onMissingCell);
    explorerOf(map).reveal(cellsInSight(map, at, sight), 'arrival');
  }
}

const withoutHeroes = (stacks: readonly SavedStack[]) =>
  stacksWith(stacks, (token) => !isHeroToken(token));

function restoreOnNewDrawing(
  map: HexMapModel,
  { stacks, explored }: SavedBoard,
  ctx: RestoreContext,
): void {
  restoreExplored(map, explored, ctx.onMissingCell);
  restoreStacks(map, withoutHeroes(stacks), ctx.onMissingCell);
  restoreMovedHeroes(map, stacks, ctx);
}

function restoreOnSameDrawing(
  map: HexMapModel,
  { stacks, explored }: SavedBoard,
  ctx: RestoreContext,
): void {
  const isBlocked = ({ at }: SavedStack) => ctx.blocked.has(coordinateKey(at));
  const covered = stacks.filter(isBlocked);
  restoreExplored(map, explored, ctx.onMissingCell);
  restoreStacks(
    map,
    [...stacks.filter((stack) => !isBlocked(stack)), ...withoutHeroes(covered)],
    ctx.onMissingCell,
  );
  restoreMovedHeroes(map, covered, ctx);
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
  const onMissingCell = drawingChanged ? drop : refuseMissingCell;
  refuseSavedDrawnIds(map, saved.stacks);
  adoptDrawnChanges({ map, locationKey }, saved.drawnChanges, {
    drawingChanged,
    onObsolete: onMissingCell,
  });
  const blocked = cellsBlockedByDrawing({ map, locationKey }, saved.stacks);
  const restore = drawingChanged ? restoreOnNewDrawing : restoreOnSameDrawing;
  restore(map, saved, { sight, blocked, onMissingCell });
  const returnMoves = returnHex && (drawingChanged || blocked.has(coordinateKey(returnHex)));
  return {
    locationKey,
    owner,
    map,
    background,
    descriptor,
    dropContext,
    returnHex: returnMoves ? standingCell(map, returnHex, blocked) : returnHex,
    worldSeed,
    engagement,
    questEntrances: { ...doc.questEntrances },
  };
}

function withKnownConnectors(world: ServerWorld): ServerWorld {
  assertCatalogueConnectors(world.map);
  return world;
}

export function deserializeWorldDocument(saved: SavedBoard, options: LoadOptions): ServerWorld {
  const { document } = saved;
  const format = requireWorldDocumentFormat(document);
  return readSaveDocument(format, () => {
    if (format === BOARD_WORLD_FORMAT)
      return withKnownConnectors(readBoardWorld(saved, options.game));
    const { mapId, locationKey } = document as { mapId?: unknown; locationKey?: unknown };
    const drop = (reason: string) =>
      options.warn?.(`World ${String(mapId)} (${String(locationKey)}) dropped ${reason}`);
    return withKnownConnectors(loadStaticWorld(saved, options, drop));
  });
}
