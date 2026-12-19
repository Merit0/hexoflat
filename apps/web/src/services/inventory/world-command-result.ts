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
  reach?: z.infer<typeof worldReachSchema>;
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
};

export function worldResultOf(response: IncomingWorldResponse, mapId?: string): WorldCommandResult {
  const receipt = 'walk' in response ? response.walk : undefined;
  const projection = worldProjectionSchema.safeParse({
    revealed: response.revealed,
    reach: response.reach,
    hero: response.hero,
    engagement: response.engagement,
    walk: receipt,
    at: 'at' in response ? response.at : undefined,
  });
  if (!projection.success) throw new InvalidWorldResponseError(projection.error);
  const common = {
    ...projection.data,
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

let playerReachListener: ((result: WorldCommandResult) => void) | undefined;

export function bindPlayerReach(listener: NonNullable<typeof playerReachListener>): void {
  playerReachListener = listener;
}

export function publishPlayerReach(
  response: PlayerCommandResponse,
  hero: WorldCommandResponse['hero'],
): void {
  if (!hero || !('reach' in response) || response.reach === undefined) return;
  const { reach, result, commandId, aggregates } = response;
  const revealed = 'revealed' in response ? response.revealed : undefined;
  playerReachListener?.(
    worldResultOf(
      {
        result,
        commandId,
        aggregates,
        reach,
        revealed,
        hero,
        events: [],
        effects: [],
      },
      hero.mapId,
    ),
  );
}
