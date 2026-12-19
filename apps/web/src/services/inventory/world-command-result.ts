import {
  cellCoordinatesSchema,
  clientWorldSnapshotSchema,
  revealedCellsResponseSchema,
  worldWalkSchema,
} from '@hexoflat/engine/world/server-world';
import { z } from 'zod';
import type { ClientEngagement } from '@hexoflat/engine/squads/engagement';
import type { DomainEvent } from '@hexoflat/engine/commands/types';
import type { WorldEffect } from '@hexoflat/engine/world/server-ports';
import type { WorldCommandResponse } from '@/services/player/player-socket';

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
});

export class InvalidWorldResponseError extends Error {
  readonly code = 'INVALID_WORLD_RESPONSE';

  constructor(cause: unknown) {
    super('Invalid world command response', { cause });
    this.name = 'InvalidWorldResponseError';
  }
}

export function worldResultOf(response: WorldCommandResponse, mapId?: string): WorldCommandResult {
  const receipt = 'walk' in response ? response.walk : undefined;
  const projection = worldProjectionSchema.safeParse({
    revealed: response.revealed,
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
