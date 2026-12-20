import {
  cellCoordinatesSchema,
  clientWorldSnapshotSchema,
  revealedCellsResponseSchema,
  worldReachSchema,
  worldWalkSchema,
} from '@hexoflat/engine/world/server-world';
import { z } from 'zod';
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
  | 'DEV_RESET_DELVES'
  | 'WORLD_ENTER'
  | 'WORLD_MOVE_TO'
  | 'REQUEST_EFFORT_STEP'
  | 'ANSWER_EFFORT_STEP'
  | 'WORLD_ACTION'
  | 'WORLD_TICK'
  | 'WORLD_TRAVEL'
  | 'WORLD_PORTAL_OPEN'
  | 'WORLD_PORTAL_ENTER'
  | 'WORLD_PORTAL_CLOSE'
  | 'WORLD_PORTAL_FLEE'
  | 'WORLD_BATTLE';

export interface WorldCommandResult {
  ok: boolean;
  code?: string;
  at?: z.infer<typeof cellCoordinatesSchema>;
  reach?: ReachTree;
  tokenEvents?: WorldCommandResponse['tokenEvents'];
  revealed: WorldCommandResponse['revealed'];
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
  reach?: unknown;
  walk?: unknown;
  at?: unknown;
};

export function worldResultOf(response: IncomingWorldResponse, mapId?: string): WorldCommandResult {
  const projection = worldProjectionSchema.safeParse({
    revealed: response.revealed,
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
  if (!reach && (response.result === 'applied' || fields.hero))
    throw new InvalidReachError('Missing reach in loaded world response');
  const walkedTo =
    !response.travel && !response.replayed ? fields.walk?.steps.at(-1)?.coordinates : undefined;
  const origin = response.result === 'applied' ? (walkedTo ?? fields.hero?.coordinates) : undefined;
  const common = {
    ...fields,
    ...(reach ? { reach: reachTreeOf(reach, origin) } : {}),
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
  const status =
    response.result === 'applied'
      ? { ok: true, code: response.code }
      : { ok: false, code: response.code ?? response.result };
  return { ...common, ...status };
}

const playerReachSchema = revealedCellsResponseSchema.extend({ reach: worldReachSchema });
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
  hero: WorldCommandResponse['hero'],
  listener: PlayerReachListener | null,
): void {
  if (!('reach' in response) || response.reach === undefined) return;
  if (!hero) throw new InvalidReachError('Missing hero position in player reach response');
  if (!listener) throw new UnboundPlayerReachListenerError();
  const revealed = 'revealed' in response ? response.revealed : undefined;
  const projection = playerReachSchema.safeParse({ reach: response.reach, revealed });
  if (!projection.success) throw new InvalidReachError(projection.error);
  listener({
    hero,
    revealed: projection.data.revealed,
    reach: reachTreeOf(projection.data.reach, hero.coordinates),
  });
}
