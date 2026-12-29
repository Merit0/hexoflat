import { z } from 'zod';
import { TOKEN_FACES } from '../abstraction/hexobject-abstraction';
import { CELL_TYPE_IDS } from '../boards/cell-type';
import { isTerrainAlwaysVisible } from '../boards/terrain';
import { EXIT_SIDES } from '../boards/exits';
import type { QuestEntranceAssociations } from '../quests/quest-map-state';
import { CONTENT_VERSION, isReadableContentVersion } from '../content/content-version';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type HexMapModel from '../map/models/hex-map-model';
import { LOCATION_KEYS, type LocationKey } from '../registry/location-key';
import type { CreatedBoard } from '../registry/world-map-registry';
import type { TFogPolicy } from '../board-setup/board-fog-policy';
import { locationDropContext } from '../registry/location-drop-context';
import { dropContextSchema, type DropContext } from '../tokens/drop-context';
import {
  recipeBoardDescriptorSchema,
  staticBoardDescriptorSchema,
  type BoardDescriptor,
} from '../boards/board-descriptors';
import { mapTierSchema } from '../tokens/token-keys';
import { HAND_SLOTS } from '../tools/hero-tools';
import { TOKEN_ACTIONS } from '../enums/hex-action-type';
import type { BoardGeneration } from '../board-setup/pipeline/generation-diagnostics';
import { sha256Hex } from '../utils/hash/sha256';
import { deriveStream } from '../utils/random-seeded';
import { clientEngagementSchema, type Engagement } from '../squads/engagement';
import { findEntryHex } from './hero-placement';
import { boardOwnerOf, type BoardOwner } from './board-owner';
import { requireArrival } from './board-arrival';
import { explorerOf } from './game-boards';
import { cellsInSight, type HeroSight } from './hero-sight';
import { BOARD_WORLD_FORMAT, documentFormatOf } from './world-document-format';

export interface ServerWorld {
  locationKey: LocationKey;
  owner: BoardOwner;
  map: HexMapModel;
  background: string;
  descriptor: BoardDescriptor | null;
  boardGeneration?: BoardGeneration;
  dropContext?: DropContext;
  returnHex: IHexCoordinates | null;
  worldSeed: string;
  engagement: Engagement | null;
  questEntrances?: QuestEntranceAssociations;
}

export const cellCoordinatesSchema = z.strictObject({
  columnIndex: z.number().int(),
  rowIndex: z.number().int(),
});
const revealedCellSchema = z.strictObject({
  kind: z.literal('revealed'),
  coordinates: cellCoordinatesSchema,
  cellType: z.enum(CELL_TYPE_IDS),
  mapConnector: z.enum(EXIT_SIDES).nullable(),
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

const clientTokenViewSchema = z.strictObject({
  id: z.string().min(1),
  kind: z.string().min(1),
  coordinates: cellCoordinatesSchema,
  face: z.enum(TOKEN_FACES).optional(),
  activeKind: z.string().min(1).nullable().optional(),
  options: z.array(z.strictObject({ toolId: z.string().min(1), action: z.enum(TOKEN_ACTIONS) })),
});
export type ClientTokenView = Readonly<z.infer<typeof clientTokenViewSchema>>;

export function shownKindOf({ kind, activeKind }: Pick<ClientTokenView, 'kind' | 'activeKind'>) {
  return activeKind ?? kind;
}

const clientBoardDescriptorSchema = z.discriminatedUnion('kind', [
  staticBoardDescriptorSchema,
  recipeBoardDescriptorSchema.omit({ seed: true }).extend({
    params: z.strictObject({ tier: mapTierSchema.optional() }),
  }),
]);

const toolUseOptionSchema = z.union([
  z.strictObject({ toolId: z.string().min(1), places: z.array(cellCoordinatesSchema).min(1) }),
  z.strictObject({ toolId: z.string().min(1), refusal: z.string().min(1) }),
]);
export type ToolUseOption = z.infer<typeof toolUseOptionSchema>;

export const clientWorldSnapshotSchema = z.strictObject({
  contentVersion: z.literal(CONTENT_VERSION),
  locationKey: z.enum(LOCATION_KEYS),
  descriptor: clientBoardDescriptorSchema.nullable(),
  dropContext: dropContextSchema,
  questEntrances: z.record(z.string(), z.string().min(1)).optional(),
  boardId: z.string().min(1),
  cells: z.array(clientCellViewSchema),
  tokens: z.array(clientTokenViewSchema),
  portalExpiry: z
    .strictObject({ originId: z.string().min(1), remainingMs: z.number().int().nonnegative() })
    .optional(),
  toolUses: z.array(toolUseOptionSchema).optional(),
  tools: z.array(
    z.strictObject({
      id: z.string().min(1),
      kind: z.string().min(1),
      slot: z.enum(HAND_SLOTS),
    }),
  ),
  reach: worldReachSchema,
  engagement: clientEngagementSchema.nullable(),
});

export type ClientWorldSnapshot = z.infer<typeof clientWorldSnapshotSchema>;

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

function cellsKnownFromDrawing({ cells }: HexMapModel, fogPolicy: TFogPolicy): IHexCoordinates[] {
  return cells
    .filter(({ cellType }) => fogPolicy === 'ALL_REVEALED' || isTerrainAlwaysVisible(cellType))
    .map(({ coordinates }) => coordinates);
}

export function buildServerWorld(
  input: {
    locationKey: LocationKey;
    worldSeed: string;
    sight: HeroSight;
    background: string;
    fogPolicy: TFogPolicy;
  },
  created: CreatedBoard,
): ServerWorld {
  const { locationKey, worldSeed, sight, background, fogPolicy } = input;
  const { map, generation } = created;
  const boardGeneration = generation && {
    ...generation,
    hash: sha256Hex(JSON.stringify(map.toJSON())),
  };
  const explorer = explorerOf(map);
  explorer.reveal(cellsKnownFromDrawing(map, fogPolicy), 'drawing');

  const entry = requireArrival(
    findEntryHex(map, locationKey, deriveStream(worldSeed, 'world')),
    'BOARD_ENTRY',
    { locationKey, map },
  );
  explorer.reveal(cellsInSight(map, entry, sight), 'arrival');

  return {
    locationKey,
    owner: boardOwnerOf(created.descriptor, locationKey),
    map,
    background,
    descriptor: created.descriptor,
    ...(boardGeneration ? { boardGeneration } : {}),
    dropContext: locationDropContext(locationKey, created.descriptor),
    returnHex: entry,
    worldSeed,
    engagement: null,
  };
}
