import { knowledgeStateSchema, type KnowledgeState } from '../knowledge/state';
import type { BoardIdentity, ISerializedHexMap } from '../map/models/hex-map-model';
import type { HeroState } from '../hero-movement/hero-state';
import { CONTENT_VERSION, isReadableContentVersion } from '../content/content-version';
import { sha256Hex } from '../utils/hash/sha256';
import { GameBoards } from '../world/game-boards';
import type { RngState } from '../utils/random-seeded';
import type { HexEngineState } from './apply-command';
import { engagementSchema, type Engagement } from '../squads/engagement';
import { inventoryStateSchema, type InventoryState } from '../inventory/inventory-state';
import { boardFromJson, explorerOf } from '../world/game-boards';
import { refuseMissingCell, restoreExplored } from '../world/saved-board';

export interface SnapshotPayload {
  version: number;
  board: BoardIdentity;
  map: ISerializedHexMap;
  explored: readonly string[];
  heroes: Record<string, HeroState>;
  /** SHA-256 of `{ version, map, heroes }`, checked in `deserializeState`. */
  checksum: string;
  rngState?: RngState;
  knowledge?: KnowledgeState;
  engagement?: Engagement;
  inventory?: InventoryState;
}

/** Thrown by `deserializeState` — never partially deserializes a bad payload. */
export class StaleSnapshotError extends Error {
  constructor(
    public readonly payloadVersion: number,
    public readonly expectedVersion: number,
  ) {
    super(
      `Stale snapshot: payload is content version ${payloadVersion}, engine expects ${expectedVersion}.`,
    );
    this.name = 'StaleSnapshotError';
  }
}

export class SnapshotChecksumError extends Error {
  constructor() {
    super('Snapshot checksum mismatch — refusing to deserialize a possibly corrupted payload.');
    this.name = 'SnapshotChecksumError';
  }
}

function computeChecksum(content: {
  version: number;
  map: ISerializedHexMap;
  heroes: Record<string, HeroState>;
}): string {
  return sha256Hex(JSON.stringify(content));
}

function freshRngState(): RngState {
  return { seed: crypto.randomUUID(), counter: 0 };
}

export function serializeState(state: HexEngineState): SnapshotPayload {
  const content = {
    version: CONTENT_VERSION,
    board: { id: state.map.id, mapId: state.map.mapId },
    map: state.map.toJSON(),
    explored: explorerOf(state.map).exploredKeys(),
    heroes: state.heroes,
    ...(state.knowledge ? { knowledge: state.knowledge } : {}),
    ...(state.engagement ? { engagement: state.engagement } : {}),
    ...(state.inventory ? { inventory: state.inventory } : {}),
  };
  return {
    ...content,
    checksum: computeChecksum(content),
    rngState: state.rngState ?? freshRngState(),
  };
}

export function deserializeState(payload: SnapshotPayload, game: GameBoards): HexEngineState {
  if (!isReadableContentVersion(payload.version)) {
    throw new StaleSnapshotError(payload.version, CONTENT_VERSION);
  }

  const { checksum, rngState, ...content } = payload;
  if (computeChecksum(content) !== checksum) {
    throw new SnapshotChecksumError();
  }

  const map = boardFromJson(payload.map, payload.board, game.tokens);
  restoreExplored(map, payload.explored, refuseMissingCell);
  return {
    map,
    heroes: payload.heroes,
    ...(payload.knowledge ? { knowledge: knowledgeStateSchema.parse(payload.knowledge) } : {}),
    ...(payload.engagement ? { engagement: engagementSchema.parse(payload.engagement) } : {}),
    ...(payload.inventory
      ? { inventory: inventoryStateSchema.parse(payload.inventory) as InventoryState }
      : {}),
    rngState: rngState ?? freshRngState(),
  };
}
