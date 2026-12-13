import { z } from 'zod';
import { battleStateSchema } from '../battle/battle-state';
import { boardDocumentOf, boardDocumentSchema, boardJsonOf } from '../boards/board-document';
import { boardGenerationSchema } from '../boards/pipeline/generation-diagnostics';
import { CONTENT_VERSION } from '../content/content-version';
import { entryPuzzleStateSchema } from '../delves/secret-path';
import HexMapModel from '../map/models/hex-map-model';
import { isDelveLocation, LOCATION_KEYS } from '../registry/location-key';
import { engagementSchema } from '../squads/engagement';
import { dropContextSchema } from '../tokens/drop-context';
import { boardOwnerSchema } from './board-owner';
import type { GameBoards } from './game-boards';
import { worldDropContext, type ServerWorld } from './server-world';
import { BOARD_WORLD_FORMAT } from './world-document-format';
import { returnHexOf } from './hero-presence';

const boardDescriptorSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('STATIC'),
    id: z.string().min(1),
    drawingHash: z.string().min(1).optional(),
  }),
  z.strictObject({
    kind: z.literal('RECIPE'),
    recipeId: z.string().min(1),
    version: z.number().int(),
    seed: z.string(),
    params: z.record(z.string(), z.unknown()),
    attempt: z.number().int(),
  }),
]);

export const boardWorldDocumentSchema = z
  .strictObject({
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
    battle: battleStateSchema.nullable(),
    entryPuzzle: entryPuzzleStateSchema.optional(),
    questEntrances: z.record(z.string(), z.string().min(1)).optional(),
    nextTokenSerial: z.number().int().min(1).optional(),
    board: boardDocumentSchema,
  })
  .refine(
    ({ locationKey, nextTokenSerial }) =>
      !isDelveLocation(locationKey) || nextTokenSerial !== undefined,
    {
      path: ['nextTokenSerial'],
      message: 'A stored delve board needs its next token serial',
    },
  );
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
    battle: world.battle,
    ...(world.entryPuzzle ? { entryPuzzle: world.entryPuzzle } : {}),
    ...(world.questEntrances && Object.keys(world.questEntrances).length
      ? { questEntrances: world.questEntrances }
      : {}),
    ...(isDelveLocation(world.locationKey) && world.map.tokenIds
      ? { nextTokenSerial: world.map.tokenIds.next }
      : {}),
    board: boardDocumentOf(world.map.toJSON()),
  };
}

export function readBoardWorld(raw: unknown, now: number, game: GameBoards): ServerWorld {
  const doc = boardWorldDocumentSchema.parse(raw);
  const isDelve = isDelveLocation(doc.locationKey);
  const map = HexMapModel.fromJSON(boardJsonOf(doc.board), now, {
    keepUseActions: true,
    tokens: game.tokens,
    ...(isDelve && doc.nextTokenSerial
      ? { tokenIds: { boardId: doc.mapId, next: doc.nextTokenSerial } }
      : {}),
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
    battle: doc.battle,
    ...(doc.entryPuzzle ? { entryPuzzle: doc.entryPuzzle } : {}),
    questEntrances: isDelve ? undefined : { ...doc.questEntrances },
  };
}
