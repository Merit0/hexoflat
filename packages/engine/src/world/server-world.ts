import { entryPuzzleStateSchema, type EntryPuzzleState } from '../delves/secret-path';
import { z } from 'zod';
import { TERRAIN_IDS } from '../boards/terrain';
import { EXIT_SIDES } from '../boards/exits';
import type { QuestEntranceAssociations } from '../quests/quest-map-state';
import { CONTENT_VERSION, isReadableContentVersion } from '../content/content-version';
import { initFog } from '../map/fog-service';
import { revealHeroSight, type HeroSight } from '../map/hero-fog';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import HexMapModel, { type ISerializedHexMap } from '../map/models/hex-map-model';
import { LOCATION_KEYS, isDelveLocation, type LocationKey } from '../registry/location-key';
import type { CreatedBoard } from '../registry/world-map-registry';
import { locationDropContext } from '../registry/location-drop-context';
import { dropContextSchema, type DropContext } from '../tokens/drop-context';
import {
  recipeBoardDescriptorSchema,
  staticBoardDescriptorSchema,
  type BoardDescriptor,
} from '../boards/board-descriptors';
import { mapTierSchema } from '../tokens/token-keys';
import {
  boardGenerationSchema,
  type BoardGeneration,
} from '../board-setup/pipeline/generation-diagnostics';
import { sha256Hex } from '../utils/hash/sha256';
import { deriveStream } from '../utils/random-seeded';
import { clientEngagementSchema, engagementSchema, type Engagement } from '../squads/engagement';
import { findEntryHex } from './hero-placement';
import { boardOwnerOf, boardOwnerSchema, type BoardOwner } from './board-owner';
import { requireArrival } from './board-arrival';
import { GameBoards } from './game-boards';
import { BOARD_WORLD_FORMAT, documentFormatOf } from './world-document-format';
import { returnHexOf } from './hero-presence';
import { boardFromJson } from './game-boards';

export interface ServerWorld {
  locationKey: LocationKey;
  mapId: string;
  owner: BoardOwner;
  map: HexMapModel;
  descriptor: BoardDescriptor | null;
  boardGeneration?: BoardGeneration;
  dropContext?: DropContext;
  heroCoordinates: IHexCoordinates | null;
  worldSeed: string;
  engagement: Engagement | null;
  entryPuzzle?: EntryPuzzleState;
  questEntrances?: QuestEntranceAssociations;
}

export const serializedWorldSchema = z.object({
  contentVersion: z.literal(CONTENT_VERSION),
  locationKey: z.enum(LOCATION_KEYS),
  mapId: z.string().min(1),
  owner: boardOwnerSchema.optional(),
  map: z.custom<ISerializedHexMap>((value) => typeof value === 'object' && value !== null),
  descriptor: z.unknown().nullable(),
  boardGeneration: boardGenerationSchema.optional(),
  dropContext: dropContextSchema,
  heroCoordinates: z
    .object({ columnIndex: z.number().int(), rowIndex: z.number().int() })
    .nullable(),
  worldSeed: z.string().min(1),
  engagement: engagementSchema.nullable(),
  current: z.boolean().optional(),
  entryPuzzle: entryPuzzleStateSchema.optional(),
  questEntrances: z.record(z.string(), z.string().min(1)).optional(),
});
export type SerializedWorld = z.infer<typeof serializedWorldSchema>;

export const cellCoordinatesSchema = serializedWorldSchema.shape.heroCoordinates.unwrap().strict();
const revealedCellSchema = z.strictObject({
  kind: z.literal('revealed'),
  coordinates: cellCoordinatesSchema,
  cellType: z.enum(TERRAIN_IDS),
  mapConnector: z.enum(EXIT_SIDES).nullable(),
  regionId: z.string().nullable(),
  background: z.string().min(1),
});
export const worldReachSchema = z.array(
  z.strictObject({
    at: cellCoordinatesSchema,
    via: cellCoordinatesSchema,
    steps: z.number().int().positive(),
    cost: z.number().int().nonnegative(),
  }),
);
export type WorldReach = z.infer<typeof worldReachSchema>;

export const revealedCellsResponseSchema = z.strictObject({
  revealed: z.array(revealedCellSchema),
});

const walkSteps = z.array(
  revealedCellsResponseSchema.extend({ coordinates: cellCoordinatesSchema }),
);
export const refusedStepWalkSchema = z.strictObject({
  steps: walkSteps,
  stopReason: z.literal('STEP_REFUSED'),
  code: z.string().min(1),
  at: cellCoordinatesSchema,
});
export const worldWalkSchema = z.union([
  z.strictObject({
    steps: walkSteps,
    stopReason: z.enum(['TARGET_REACHED', 'AMBUSH', 'MAP_CONNECTOR']),
  }),
  refusedStepWalkSchema,
  z.strictObject({
    steps: walkSteps,
    stopReason: z.literal('TRAVEL_REFUSED'),
    code: z.string().min(1),
  }),
]);
export type WorldWalk = z.infer<typeof worldWalkSchema>;

const clientCellViewSchema = z.discriminatedUnion('kind', [
  revealedCellSchema,
  z.strictObject({
    kind: z.literal('hidden'),
    coordinates: cellCoordinatesSchema,
  }),
]);
export type ClientCellView = Readonly<z.infer<typeof clientCellViewSchema>>;

const clientBoardDescriptorSchema = z.discriminatedUnion('kind', [
  staticBoardDescriptorSchema,
  recipeBoardDescriptorSchema.omit({ seed: true }).extend({
    params: z.strictObject({ tier: mapTierSchema.optional() }),
  }),
]);

export const clientWorldSnapshotSchema = z.strictObject({
  contentVersion: serializedWorldSchema.shape.contentVersion,
  locationKey: serializedWorldSchema.shape.locationKey,
  descriptor: clientBoardDescriptorSchema.nullable(),
  dropContext: serializedWorldSchema.shape.dropContext,
  heroCoordinates: cellCoordinatesSchema.nullable(),
  questEntrances: serializedWorldSchema.shape.questEntrances,
  boardId: serializedWorldSchema.shape.mapId,
  cells: z.array(clientCellViewSchema),
  reach: worldReachSchema,
  engagement: clientEngagementSchema.nullable(),
});

export type ClientWorldSnapshot = z.infer<typeof clientWorldSnapshotSchema>;

export function serializeWorld(
  world: ServerWorld,
): SerializedWorld & Pick<ServerWorld, 'descriptor'> {
  return {
    contentVersion: CONTENT_VERSION,
    locationKey: world.locationKey,
    mapId: world.mapId,
    owner: world.owner,
    map: world.map.toJSON(),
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
  };
}

export class StaleWorldError extends Error {
  constructor(
    readonly found: unknown,
    readonly locationKey: LocationKey,
    readonly mapId: string,
  ) {
    super(`World ${mapId} has content version ${String(found)}, expected ${CONTENT_VERSION}`);
    this.name = 'StaleWorldError';
  }
}

const staleWorldHeaderSchema = z.object({
  contentVersion: z.unknown(),
  locationKey: z.enum(LOCATION_KEYS),
  mapId: z.string().min(1),
});

export function staleWorldOf(raw: unknown): StaleWorldError | null {
  const format = documentFormatOf(raw);
  if (format !== undefined && format !== BOARD_WORLD_FORMAT) return null;
  const header = staleWorldHeaderSchema.safeParse(raw);
  if (!header.success || isReadableContentVersion(header.data.contentVersion)) return null;
  return new StaleWorldError(
    header.data.contentVersion,
    header.data.locationKey,
    header.data.mapId,
  );
}

export function worldDropContext(
  world: Pick<ServerWorld, 'locationKey' | 'descriptor' | 'dropContext'>,
): DropContext {
  return { ...(world.dropContext ?? locationDropContext(world.locationKey, world.descriptor)) };
}

export function deserializeWorld(raw: unknown, game: Pick<GameBoards, 'tokens'>): ServerWorld {
  const stale = staleWorldOf(raw);
  if (stale) throw stale;
  return hydrateWorld(serializedWorldSchema.parse(raw), game);
}

function hydrateWorld(parsed: SerializedWorld, game: Pick<GameBoards, 'tokens'>): ServerWorld {
  const map = boardFromJson(
    parsed.map,
    { id: parsed.mapId, mapId: parsed.locationKey },
    game.tokens,
  );
  const descriptor = parsed.descriptor as BoardDescriptor | null;
  return {
    locationKey: parsed.locationKey,
    mapId: parsed.mapId,
    owner: parsed.owner ?? boardOwnerOf(descriptor, parsed.locationKey),
    map,
    descriptor,
    ...(parsed.boardGeneration ? { boardGeneration: parsed.boardGeneration } : {}),
    dropContext: parsed.dropContext,
    heroCoordinates: parsed.heroCoordinates,
    worldSeed: parsed.worldSeed,
    engagement: parsed.engagement,
    ...(parsed.entryPuzzle ? { entryPuzzle: parsed.entryPuzzle } : {}),
    questEntrances: isDelveLocation(parsed.locationKey) ? undefined : { ...parsed.questEntrances },
  };
}

export function buildServerWorld(
  input: {
    locationKey: LocationKey;
    mapId: string;
    worldSeed: string;
    sight: HeroSight;
  },
  created: CreatedBoard,
): ServerWorld {
  const { locationKey, mapId, worldSeed, sight } = input;
  const { map, generation } = created;
  const boardGeneration = generation && {
    ...generation,
    hash: sha256Hex(JSON.stringify(map.toJSON())),
  };
  initFog(map);

  const entry = requireArrival(
    findEntryHex(map, locationKey, deriveStream(worldSeed, 'world')),
    'BOARD_ENTRY',
    { locationKey, mapId },
  );
  revealHeroSight(map, entry, sight);

  return {
    locationKey,
    mapId,
    owner: boardOwnerOf(created.descriptor, locationKey),
    map,
    descriptor: created.descriptor,
    ...(boardGeneration ? { boardGeneration } : {}),
    dropContext: locationDropContext(locationKey, created.descriptor),
    heroCoordinates: entry,
    worldSeed,
    engagement: null,
  };
}
