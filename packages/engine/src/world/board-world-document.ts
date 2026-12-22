import { z } from 'zod';
import { boardDescriptorSchema } from '../boards/board-descriptors';
import {
  BoardDocumentError,
  boardDocumentOf,
  boardDocumentSchema,
  boardJsonOf,
} from '../boards/board-document';
import { boardGenerationSchema } from '../boards/pipeline/generation-diagnostics';
import { CONTENT_VERSION } from '../content/content-version';
import { entryPuzzleStateSchema } from '../delves/secret-path';

import { isDelveLocation, LOCATION_KEYS } from '../registry/location-key';
import { engagementSchema } from '../squads/engagement';
import { dropContextSchema } from '../tokens/drop-context';
import { boardOwnerSchema } from './board-owner';
import type { GameBoards } from './game-boards';
import { worldDropContext, type ServerWorld } from './server-world';
import { BOARD_WORLD_FORMAT } from './world-document-format';
import { returnHexOf } from './hero-presence';
import { boardFromJson } from './game-boards';
import { restoreStacks, type SavedStack } from './restore-placement';

export const boardWorldDocumentSchema = z.strictObject({
  format: z.literal(BOARD_WORLD_FORMAT),
  contentVersion: z.literal(CONTENT_VERSION),
  locationKey: z.enum(LOCATION_KEYS),
  mapId: z.string().min(1),
  owner: boardOwnerSchema,
  descriptor: boardDescriptorSchema.nullable(),
  boardGeneration: boardGenerationSchema.optional(),
  dropContext: dropContextSchema,
  heroCoordinates: z
    .strictObject({ columnIndex: z.number().int(), rowIndex: z.number().int() })
    .nullable(),
  worldSeed: z.string().min(1),
  engagement: engagementSchema.nullable(),
  entryPuzzle: entryPuzzleStateSchema.optional(),
  questEntrances: z.record(z.string(), z.string().min(1)).optional(),
  board: boardDocumentSchema,
});
export type BoardWorldDocument = z.infer<typeof boardWorldDocumentSchema>;

export function writeBoardWorld(world: ServerWorld): BoardWorldDocument {
  return {
    format: BOARD_WORLD_FORMAT,
    contentVersion: CONTENT_VERSION,
    locationKey: world.locationKey,
    mapId: world.mapId,
    owner: world.owner,
    descriptor: world.descriptor,
    ...(world.boardGeneration ? { boardGeneration: world.boardGeneration } : {}),
    dropContext: worldDropContext(world),
    heroCoordinates: returnHexOf(world),
    worldSeed: world.worldSeed,
    engagement: world.engagement,
    ...(world.entryPuzzle ? { entryPuzzle: world.entryPuzzle } : {}),
    ...(world.questEntrances && Object.keys(world.questEntrances).length
      ? { questEntrances: world.questEntrances }
      : {}),
    board: boardDocumentOf(world.map.toJSON()),
  };
}

export function readBoardWorld(
  raw: unknown,
  game: GameBoards,
  stacks: readonly SavedStack[] = [],
): ServerWorld {
  const doc = boardWorldDocumentSchema.parse(raw);
  const isDelve = isDelveLocation(doc.locationKey);
  const map = boardFromJson(
    boardJsonOf(doc.board),
    { id: doc.mapId, mapId: doc.locationKey },
    { keepUseActions: true, tokens: game.tokens },
  );
  restoreStacks(map, stacks, (reason) => {
    throw new BoardDocumentError(reason);
  });
  return {
    locationKey: doc.locationKey,
    mapId: doc.mapId,
    owner: doc.owner,
    map,
    descriptor: doc.descriptor,
    ...(doc.boardGeneration ? { boardGeneration: doc.boardGeneration } : {}),
    dropContext: doc.dropContext,
    heroCoordinates: doc.heroCoordinates,
    worldSeed: doc.worldSeed,
    engagement: doc.engagement,
    ...(doc.entryPuzzle ? { entryPuzzle: doc.entryPuzzle } : {}),
    questEntrances: isDelve ? undefined : { ...doc.questEntrances },
  };
}
