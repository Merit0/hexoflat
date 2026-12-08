import { entryPuzzleStateSchema, type EntryPuzzleState } from '../delves/secret-path';
import { z } from 'zod';
import { restoreQuestEntrances, type QuestEntranceAssociations } from '../quests/quest-map-state';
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
import { upcastDimensionVocabulary } from '../dimensions/upcast-vocabulary';
import { dropContextSchema, type DropContext } from '../tokens/drop-context';
import type { BoardDescriptor } from '../boards/board-descriptors';
import {
  boardGenerationSchema,
  type BoardGeneration,
} from '../boards/pipeline/generation-diagnostics';
import { sha256Hex } from '../utils/hash/sha256';
import { deriveStream } from '../utils/random-seeded';
import { applyCommand } from '../commands/apply-command';
import { engagementSchema, type Engagement } from '../squads/engagement';
import {
  battleStateSchema,
  type BattleState,
  type BattleTokenSecret,
} from '../battle/battle-state';
import { createRecordingPorts } from './server-ports';
import { findEntryHex } from './hero-placement';
import { adoptDelveTokenIds } from './delve-token-ids';
import { boardOwnerOf, boardOwnerSchema, type BoardOwner } from './board-owner';
import { requireArrival } from './board-arrival';
import { GameBoards } from './game-boards';
import { BOARD_WORLD_FORMAT, documentFormatOf } from './world-document-format';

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
  boardGeneration: boardGenerationSchema.optional().catch(undefined),
  dropContext: dropContextSchema.optional(),
  heroCoordinates: z
    .object({ columnIndex: z.number().int(), rowIndex: z.number().int() })
    .nullable(),
  worldSeed: z.string().min(1),
  engagement: engagementSchema.nullable().default(null),
  battle: battleStateSchema.nullable().default(null),
  current: z.boolean().optional(),
  entryPuzzle: entryPuzzleStateSchema.optional(),
  questEntrances: z.record(z.string(), z.string().min(1)).optional(),
  nextTokenSerial: z.number().int().min(1).optional(),
});
export type SerializedWorld = z.infer<typeof serializedWorldSchema>;

export function serializeWorld(world: ServerWorld): SerializedWorld {
  return {
    contentVersion: CONTENT_VERSION,
    locationKey: world.locationKey,
    mapId: world.mapId,
    owner: world.owner,
    map: world.map.toJSON(),
    descriptor: world.descriptor,
    ...(world.boardGeneration ? { boardGeneration: world.boardGeneration } : {}),
    dropContext: worldDropContext(world),
    heroCoordinates: world.heroCoordinates,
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

function withBattleSecret(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object') return raw;
  const world = raw as { worldSeed?: unknown; mapId?: unknown; battle?: unknown };
  const battle = world.battle as { tokenSecret?: unknown } | null | undefined;
  if (!battle || typeof battle !== 'object' || battle.tokenSecret) return raw;
  if (typeof world.worldSeed !== 'string' || typeof world.mapId !== 'string') return raw;
  const tokenSecret = worldTokenSecret({ worldSeed: world.worldSeed, mapId: world.mapId });
  return { ...world, battle: { ...battle, tokenSecret } };
}

function upcastWorldContent(raw: unknown): unknown {
  const world = withBattleSecret(upcastDimensionVocabulary(raw));
  const header = staleWorldHeaderSchema.safeParse(world);
  if (!header.success || !isReadableContentVersion(header.data.contentVersion)) return world;
  return { ...(world as object), contentVersion: CONTENT_VERSION };
}

export function deserializeWorld(
  raw: unknown,
  now: number,
  game: GameBoards = new GameBoards(),
): ServerWorld {
  const stale = staleWorldOf(raw);
  if (stale) throw stale;
  const parsed = serializedWorldSchema.parse(upcastWorldContent(raw));
  const isDelve = isDelveLocation(parsed.locationKey);
  const mapData = isDelve
    ? {
        ...parsed.map,
        tiles: parsed.map.tiles.map((tile) =>
          String(tile.hexobject?.hexobjectKey) === 'delve-entry-quest'
            ? { ...tile, hexobject: null }
            : tile,
        ),
      }
    : parsed.map;
  const boardId = MapRegistry.get(parsed.locationKey).staticDrawing?.id;
  const delveSerial = isDelve ? parsed.nextTokenSerial : undefined;
  const map = HexMapModel.fromJSON(mapData, now, {
    keepUseActions: true,
    tokens: game.tokens,
    ...(boardId
      ? {
          tokenIds: {
            boardId,
            next: nextPlaySerial(
              boardId,
              mapData.tiles.flatMap((tile) => (tile.hexobject ? [tile.hexobject.id] : [])),
            ),
          },
        }
      : {}),
    ...(delveSerial ? { tokenIds: { boardId: parsed.mapId, next: delveSerial } } : {}),
  });
  const dropContext =
    parsed.dropContext ??
    locationDropContext(parsed.locationKey, parsed.descriptor as BoardDescriptor | null);
  const descriptor = parsed.descriptor as BoardDescriptor | null;
  const world: ServerWorld = {
    locationKey: parsed.locationKey,
    mapId: parsed.mapId,
    owner: parsed.owner ?? boardOwnerOf(descriptor, parsed.locationKey),
    map,
    descriptor,
    ...(parsed.boardGeneration ? { boardGeneration: parsed.boardGeneration } : {}),
    dropContext,
    heroCoordinates: parsed.heroCoordinates,
    worldSeed: parsed.worldSeed,
    engagement: parsed.engagement,
    battle: parsed.battle
      ? { ...parsed.battle, dropContext: parsed.battle.dropContext ?? { ...dropContext } }
      : null,
    ...(parsed.entryPuzzle ? { entryPuzzle: parsed.entryPuzzle } : {}),
    questEntrances: isDelve
      ? undefined
      : restoreQuestEntrances(parsed.map, map, parsed.questEntrances),
  };
  if (isDelve && !delveSerial) adoptDelveTokenIds(world);
  return world;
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
  else if (isDelveLocation(locationKey)) adoptDelveTokenIds({ map, mapId, engagement: null });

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
