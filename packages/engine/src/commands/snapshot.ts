import { knowledgeStateSchema, type KnowledgeState } from '../knowledge/state';
import { type ISerializedHexMap } from '../map/models/hex-map-model';
import type { HeroState } from '../hero-movement/hero-state';
import { CONTENT_VERSION, isReadableContentVersion } from '../content/content-version';
import { normalizeHeroPortal } from '../portal/portal-state';
import { sha256Hex } from '../utils/hash/sha256';
import { GameBoards } from '../world/game-boards';
import type { RngState } from '../utils/random-seeded';
import type { HexEngineState } from './apply-command';
import {
  battleDocumentOf,
  battleOfDocument,
  restoreBattleDocument,
  type BattleDocument,
} from '../battle/battle-document';
import { engagementSchema, type Engagement } from '../squads/engagement';
import { inventoryStateSchema, type InventoryState } from '../inventory/inventory-state';
import { boardFromJson } from '../world/game-boards';

export interface SnapshotPayload {
  version: number;
  map: ISerializedHexMap;
  heroes: Record<string, HeroState>;
  /** SHA-256 of `{ version, map, heroes }`, checked in `deserializeState`. */
  checksum: string;
  rngState?: RngState;
  knowledge?: KnowledgeState;
  battle?: BattleDocument;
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
    map: state.map.toJSON(),
    heroes: state.heroes,
    ...(state.knowledge ? { knowledge: state.knowledge } : {}),
    ...(state.battle ? { battle: battleDocumentOf(state.battle, state.map.name) } : {}),
    ...(state.engagement ? { engagement: state.engagement } : {}),
    ...(state.inventory ? { inventory: state.inventory } : {}),
  };
  return {
    ...content,
    checksum: computeChecksum(content),
    rngState: state.rngState ?? freshRngState(),
  };
}

export function deserializeState(
  payload: SnapshotPayload,
  now: number,
  game: GameBoards,
): HexEngineState {
  if (!isReadableContentVersion(payload.version)) {
    throw new StaleSnapshotError(payload.version, CONTENT_VERSION);
  }

  const { checksum, rngState, ...content } = payload;
  if (computeChecksum(content) !== checksum) {
    throw new SnapshotChecksumError();
  }

  const saved =
    payload.battle && battleOfDocument(payload.battle, payload.battle.boardId, payload.map.name);
  if (payload.battle && !saved) throw new Error('SAVE_FORMAT_UNSUPPORTED');
  if (saved) restoreBattleDocument(saved.battle, saved.document, { game, locationKey: 'cave' });

  return {
    map: boardFromJson(payload.map, now, { tokens: game.tokens }),
    heroes: Object.fromEntries(
      Object.entries(payload.heroes).map(([id, hero]) => [id, normalizeHeroPortal(hero)]),
    ),
    ...(payload.knowledge ? { knowledge: knowledgeStateSchema.parse(payload.knowledge) } : {}),
    ...(payload.battle ? { battle: saved!.battle } : {}),
    ...(payload.engagement ? { engagement: engagementSchema.parse(payload.engagement) } : {}),
    ...(payload.inventory
      ? { inventory: inventoryStateSchema.parse(payload.inventory) as InventoryState }
      : {}),
    rngState: rngState ?? freshRngState(),
  };
}
