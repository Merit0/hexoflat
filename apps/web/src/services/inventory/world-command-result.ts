import {
  cellCoordinatesSchema,
  clientWorldSnapshotSchema,
  revealedCellsResponseSchema,
  worldReachSchema,
  worldWalkSchema,
  type ClientTokenView,
} from '@hexoflat/engine/world/server-world';
import { z } from 'zod';
import type { ProgressState } from '@hexoflat/engine/aggregates/progress-state';
import type { ClientEngagement } from '@hexoflat/engine/squads/engagement';
import type { DomainEvent } from '@hexoflat/engine/commands/types';
import type { WorldEffect } from '@hexoflat/engine/world/server-ports';
import type { PlayerCommandResponse, WorldCommandResponse } from '@/services/player/player-socket';
import {
  InvalidReachError,
  reachTreeOf,
  type HeldBoardUpdate,
  type ReachTree,
} from '@/services/world/board-snapshot';

export type TWorldCommand =
  | 'WORLD_ENTER'
  | 'WORLD_MOVE_TO'
  | 'REQUEST_EFFORT_STEP'
  | 'ANSWER_EFFORT_STEP'
  | 'WORLD_ACTION'
  | 'WORLD_INTERACT'
  | 'WORLD_EXPIRE_PORTAL'
  | 'WORLD_TRAVEL';

interface WorldCommandProjection {
  code?: string;
  at?: z.infer<typeof cellCoordinatesSchema>;
  tokenEvents?: WorldCommandResponse['tokenEvents'];
  revealed: WorldCommandResponse['revealed'];
  revealedTokens?: ClientTokenView[];
  cellOptions?: WorldCommandResponse['cellOptions'];
  hero: WorldCommandResponse['hero'];
  events: DomainEvent[];
  effects: WorldEffect[];
  engagement?: ClientEngagement | null;
  travel?: WorldCommandResponse['travel'];
  walk?: z.infer<typeof worldWalkSchema>;
  touched?: WorldCommandResponse['touched'];
  steps: NonNullable<WorldCommandResponse['steps']>;
  serverNowMs: number | null;
  replayed?: boolean;
  mapId?: string;
}

export type WorldCommandResult = WorldCommandProjection &
  ({ ok: true; reach: ReachTree } | { ok: false; reach?: ReachTree });
export type AppliedWorldCommandResult = Extract<WorldCommandResult, { ok: true }>;

export function refusedWorldCommand(code: string, mapId?: string): WorldCommandResult {
  return {
    ok: false,
    code,
    revealed: [],
    hero: null,
    events: [],
    effects: [],
    engagement: null,
    steps: [],
    serverNowMs: null,
    ...(mapId ? { mapId } : {}),
  };
}

const worldProjectionSchema = revealedCellsResponseSchema.extend({
  hero: z
    .strictObject({
      locationKey: z.string(),
      mapId: z.string(),
      coordinates: cellCoordinatesSchema.nullable(),
    })
    .nullable(),
  engagement: clientWorldSnapshotSchema.shape.engagement.optional(),
  revealedTokens: clientWorldSnapshotSchema.shape.tokens.optional(),
  cellOptions: clientWorldSnapshotSchema.shape.cellOptions,
  walk: worldWalkSchema.optional(),
  at: cellCoordinatesSchema.optional(),
  reach: worldReachSchema.optional(),
});

export class InvalidWorldResponseError extends Error {
  readonly code = 'INVALID_WORLD_RESPONSE';

  constructor(cause: unknown) {
    super('Invalid world command response', { cause });
    this.name = 'InvalidWorldResponseError';
  }
}

type IncomingWorldResponse = Omit<WorldCommandResponse, 'revealed'> & {
  revealed: unknown;
  revealedTokens?: unknown;
  reach?: unknown;
  walk?: unknown;
  at?: unknown;
};

export function worldResultOf(response: IncomingWorldResponse, mapId?: string): WorldCommandResult {
  const projection = worldProjectionSchema.safeParse({
    revealed: response.revealed,
    revealedTokens: response.revealedTokens,
    cellOptions: response.cellOptions,
    reach: response.reach,
    hero: response.hero,
    engagement: response.engagement,
    walk: response.walk,
    at: response.at,
  });
  if (!projection.success) {
    if (projection.error.issues.some(({ path }) => path[0] === 'reach'))
      throw new InvalidReachError(projection.error);
    throw new InvalidWorldResponseError(projection.error);
  }
  const { reach, ...fields } = projection.data;
  const common = {
    ...fields,
    travel: response.travel,
    tokenEvents: response.tokenEvents,
    events: response.events as DomainEvent[],
    effects: response.effects as WorldEffect[],
    touched: response.touched,
    steps: response.steps ?? [],
    serverNowMs: response.serverNowMs ?? null,
    ...(response.replayed ? { replayed: true } : {}),
    ...(mapId ? { mapId } : {}),
  };
  const refused = { ...common, ok: false as const, code: response.code ?? response.result };
  if (!reach) {
    if (response.result === 'applied' || fields.hero)
      throw new InvalidReachError('Missing reach in loaded world response', 'MISSING_REACH');
    return refused;
  }
  const origin = fields.hero?.coordinates;
  if (!origin)
    throw new InvalidReachError(
      'Missing hero position in world reach response',
      'MISSING_HERO_POSITION',
    );
  const tree = reachTreeOf(reach, origin);
  return response.result === 'applied'
    ? { ...common, ok: true, code: response.code, reach: tree }
    : { ...refused, reach: tree };
}

const playerReachSchema = revealedCellsResponseSchema.extend({
  reach: worldReachSchema,
  revealedTokens: worldProjectionSchema.shape.revealedTokens,
  cellOptions: worldProjectionSchema.shape.cellOptions,
});
export type PlayerReachListener = (update: HeldBoardUpdate) => void;

export class UnboundPlayerReachListenerError extends Error {
  readonly code = 'UNBOUND_PLAYER_REACH_LISTENER';

  constructor() {
    super('Player reach received before the session listener was bound');
    this.name = 'UnboundPlayerReachListenerError';
  }
}

export function publishPlayerReach(
  response: PlayerCommandResponse,
  place: HeldBoardUpdate['place'] | null,
  listener: PlayerReachListener | null,
): void {
  if (!('reach' in response) || response.reach === undefined) return;
  if (!place)
    throw new InvalidReachError(
      'Missing hero place for a player reach response',
      'MISSING_HERO_POSITION',
    );
  if (!listener) throw new UnboundPlayerReachListenerError();
  const revealed = 'revealed' in response ? response.revealed : undefined;
  const revealedTokens = 'revealedTokens' in response ? response.revealedTokens : undefined;
  const projection = playerReachSchema.safeParse({
    reach: response.reach,
    cellOptions: 'cellOptions' in response ? response.cellOptions : undefined,
    revealed,
    revealedTokens,
  });
  if (!projection.success) throw new InvalidReachError(projection.error);
  const progress = response.aggregates.progress?.state as Partial<ProgressState> | undefined;
  listener({
    place,
    heroCell: progress?.presence?.coordinates ?? null,
    ...projection.data,
  });
}
