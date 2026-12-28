import { z } from 'zod';
import { boardDescriptorSchema } from '../boards/board-descriptors';
import {
  BoardDocumentError,
  boardDocumentOf,
  boardDocumentSchema,
  boardJsonOf,
} from '../boards/board-document';
import { boardGenerationSchema } from '../board-setup/pipeline/generation-diagnostics';
import { CONTENT_VERSION } from '../content/content-version';
import { isDelveLocation, LOCATION_KEYS, locationRow } from '../registry/location-key';
import { engagementSchema } from '../squads/engagement';
import { dropContextSchema } from '../tokens/drop-context';
import { boardOwnerSchema } from './board-owner';
import type { GameBoards } from './game-boards';
import { worldDropContext, type ServerWorld } from './server-world';
import { BOARD_WORLD_FORMAT } from './world-document-format';
import { boardFromJson } from './game-boards';
import { restoreStacks } from './restore-placement';
import { refuseMissingCell, restoreExplored, type SavedBoard } from './saved-board';

export const boardWorldDocumentSchema = z.strictObject({
  format: z.literal(BOARD_WORLD_FORMAT),
  contentVersion: z.literal(CONTENT_VERSION),
  locationKey: z.enum(LOCATION_KEYS),
  mapId: z.string().min(1),
  owner: boardOwnerSchema,
  descriptor: boardDescriptorSchema.nullable(),
  boardGeneration: boardGenerationSchema.optional(),
  dropContext: dropContextSchema,
  returnHex: z
    .strictObject({ columnIndex: z.number().int(), rowIndex: z.number().int() })
    .nullable(),
  worldSeed: z.string().min(1),
  engagement: engagementSchema.nullable(),
  questEntrances: z.record(z.string(), z.string().min(1)).optional(),
  background: z.string(),
  board: boardDocumentSchema,
});
export type BoardWorldDocument = z.infer<typeof boardWorldDocumentSchema>;

export function writeBoardWorld(world: ServerWorld): BoardWorldDocument {
  return {
    format: BOARD_WORLD_FORMAT,
    contentVersion: CONTENT_VERSION,
    locationKey: world.locationKey,
    mapId: world.map.id,
    owner: world.owner,
    descriptor: world.descriptor,
    ...(world.boardGeneration ? { boardGeneration: world.boardGeneration } : {}),
    dropContext: worldDropContext(world),
    returnHex: world.returnHex,
    worldSeed: world.worldSeed,
    engagement: world.engagement,
    ...(world.questEntrances && Object.keys(world.questEntrances).length
      ? { questEntrances: world.questEntrances }
      : {}),
    background: world.background,
    board: boardDocumentOf(world.map.toJSON()),
  };
}

export function readBoardWorld(
  { document, stacks, explored, drawnChanges }: SavedBoard,
  game: GameBoards,
): ServerWorld {
  const doc = boardWorldDocumentSchema.parse(document);
  if (locationRow(doc.locationKey).origin === 'static')
    throw new BoardDocumentError(`map ${doc.locationKey} does not open generated boards`);
  if (drawnChanges.length)
    throw new BoardDocumentError(`generated board ${doc.mapId} has no drawn tokens to change`);
  const isDelve = isDelveLocation(doc.locationKey);
  const map = boardFromJson(
    boardJsonOf(doc.board),
    { id: doc.mapId, mapId: doc.locationKey },
    game.tokens,
  );
  restoreExplored(map, explored, refuseMissingCell);
  restoreStacks(map, stacks, refuseMissingCell);
  return {
    locationKey: doc.locationKey,
    owner: doc.owner,
    map,
    background: doc.background,
    descriptor: doc.descriptor,
    ...(doc.boardGeneration ? { boardGeneration: doc.boardGeneration } : {}),
    dropContext: doc.dropContext,
    returnHex: doc.returnHex,
    worldSeed: doc.worldSeed,
    engagement: doc.engagement,
    questEntrances: isDelve ? undefined : { ...doc.questEntrances },
  };
}
