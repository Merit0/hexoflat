import { entryPuzzleStateSchema, type EntryPuzzleState } from '../delves/secret-path';
import { z } from 'zod';
import { TERRAIN_IDS } from '../boards/terrain';
import { EXIT_SIDES } from '../boards/exits';
import type { QuestEntranceAssociations } from '../quests/quest-map-state';
import { CONTENT_VERSION, isReadableContentVersion } from '../content/content-version';
import { initFog, revealEntryTile } from '../map/fog-service';
import { revealHeroSight, type HeroSight } from '../map/hero-fog';
import { createChestContainers } from '../chests/create-chest-containers';
import { cellAnchoredTokenIds, nextPlaySerial } from '../boards/token-ids';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import HexMapModel, { type ISerializedHexMap } from '../map/models/hex-map-model';
import { findTilesMissingSpawners } from '../map/resource-hydration';
import { LOCATION_KEYS, isDelveLocation, type LocationKey } from '../registry/location-key';
import { MapRegistry, type CreatedBoard } from '../registry/world-map-registry';
import type { BoardRecipeInput } from '../content/boards/recipe-schema';
import { locationDropContext } from '../registry/location-drop-context';
import { dropContextSchema, type DropContext } from '../tokens/drop-context';
import { clientBoardDescriptorSchema, type BoardDescriptor } from '../boards/board-descriptors';
import {
  boardGenerationSchema,
  type BoardGeneration,
} from '../boards/pipeline/generation-diagnostics';
import { sha256Hex } from '../utils/hash/sha256';
import { deriveStream } from '../utils/random-seeded';
import { applyCommand } from '../commands/apply-command';
import { clientEngagementSchema, engagementSchema, type Engagement } from '../squads/engagement';
import {
  battleStateSchema,
  type BattleState,
  type BattleTokenSecret,
} from '../battle/battle-state';
import { createRecordingPorts } from './server-ports';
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
  battle: BattleState | null;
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
  battle: battleStateSchema.nullable(),
  current: z.boolean().optional(),
  entryPuzzle: entryPuzzleStateSchema.optional(),
  questEntrances: z.record(z.string(), z.string().min(1)).optional(),
  nextTokenSerial: z.number().int().min(1).optional(),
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
    battle: world.battle,
    ...(world.entryPuzzle ? { entryPuzzle: world.entryPuzzle } : {}),
    ...(world.questEntrances && Object.keys(world.questEntrances).length
      ? { questEntrances: world.questEntrances }
      : {}),
    ...(isDelveLocation(world.locationKey) && world.map.tokenIds
      ? { nextTokenSerial: world.map.tokenIds.next }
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

export function worldTokenSecret(
  world: Pick<ServerWorld, 'worldSeed' | 'mapId'>,
): BattleTokenSecret {
  return { seed: world.worldSeed, mapId: world.mapId };
}

export function deserializeWorld(
  raw: unknown,
  now: number,
  game: Pick<GameBoards, 'tokens'>,
): ServerWorld {
  const stale = staleWorldOf(raw);
  if (stale) throw stale;
  return hydrateWorld(serializedWorldSchema.parse(raw), now, game);
}

function hydrateWorld(
  parsed: SerializedWorld,
  now: number,
  game: Pick<GameBoards, 'tokens'>,
): ServerWorld {
  const isDelve = isDelveLocation(parsed.locationKey);
  const mapData = parsed.map;
  const boardId = MapRegistry.get(parsed.locationKey).staticDrawing?.id;
  const delveSerial = isDelve ? parsed.nextTokenSerial : undefined;
  const map = boardFromJson(mapData, now, {
    keepUseActions: true,
    tokens: game.tokens,
    ...(boardId
      ? {
          tokenIds: {
            boardId,
            next: nextPlaySerial(boardId, []),
          },
        }
      : {}),
    ...(delveSerial ? { tokenIds: { boardId: parsed.mapId, next: delveSerial } } : {}),
  });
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
    battle: parsed.battle,
    ...(parsed.entryPuzzle ? { entryPuzzle: parsed.entryPuzzle } : {}),
    questEntrances: isDelve ? undefined : { ...parsed.questEntrances },
  };
}

export function buildServerWorld(
  input: {
    locationKey: LocationKey;
    mapId: string;
    worldSeed: string;
    recipe: BoardRecipeInput;
    heroId: string;
    sight: HeroSight;
  },
  created: CreatedBoard,
): ServerWorld {
  const { locationKey, mapId, worldSeed, recipe, heroId, sight } = input;
  const { map, generation } = created;
  const boardGeneration = generation && {
    ...generation,
    hash: sha256Hex(JSON.stringify(cellAnchoredTokenIds(map.toJSON()))),
  };
  initFog(map);
  if (created.descriptor.kind === 'STATIC')
    map.tokenIds = { boardId: created.descriptor.id, next: 1 };

  const { ctx } = createRecordingPorts();
  for (const { tile, hexobject } of findTilesMissingSpawners(map)) {
    applyCommand(
      { map, heroes: {}, placementScope: recipe },
      {
        type: 'ADD_RESOURCE_SPAWNER',
        payload: { heroId, coordinates: tile.coordinates, hexobject },
      },
      ctx,
    );
  }
  createChestContainers(map, {
    seed: worldSeed,
    sourceId: mapId,
    dropContext: locationDropContext(locationKey, created.descriptor),
  });

  const entry = requireArrival(
    findEntryHex(map, locationKey, deriveStream(worldSeed, 'world')),
    'BOARD_ENTRY',
    { locationKey, mapId },
  );
  revealHeroSight(map, entry, sight);
  revealEntryTile(map);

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
    battle: null,
  };
}
