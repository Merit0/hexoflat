import {
  cellCoordinatesSchema,
  clientWorldSnapshotSchema,
  revealedCellsResponseSchema,
} from '@hexoflat/engine/world/server-world';
import { z } from 'zod';
import type { ClientEngagement } from '@hexoflat/engine/squads/engagement';
import type { DomainEvent } from '@hexoflat/engine/commands/types';
import type { WorldEffect } from '@hexoflat/engine/world/server-ports';
import type { WorldCommandResponse } from '@/services/player/player-socket';

export type TWorldCommand =
  | 'DEV_RESET_DELVES'
  | 'WORLD_ENTER'
  | 'WORLD_STEP'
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
  tokenEvents?: WorldCommandResponse['tokenEvents'];
  revealed: WorldCommandResponse['revealed'];
  hero: WorldCommandResponse['hero'];
  events: DomainEvent[];
  effects: WorldEffect[];
  engagement?: ClientEngagement | null;
  travel?: WorldCommandResponse['travel'];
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
});

export class InvalidWorldResponseError extends Error {
  readonly code = 'INVALID_WORLD_RESPONSE';

  constructor(cause: unknown) {
    super('Invalid world command response', { cause });
    this.name = 'InvalidWorldResponseError';
  }
}

export function worldResultOf(response: WorldCommandResponse, mapId?: string): WorldCommandResult {
  const projection = worldProjectionSchema.safeParse({
    revealed: response.revealed,
    hero: response.hero,
    engagement: response.engagement,
  });
  if (!projection.success) throw new InvalidWorldResponseError(projection.error);
  const common = {
    ...projection.data,
    tokenEvents: response.tokenEvents,
    events: response.events as DomainEvent[],
    effects: response.effects as WorldEffect[],
    travel: response.travel,
    touched: response.touched,
    steps: response.steps ?? [],
    serverNowMs: response.serverNowMs ?? null,
    ...(response.replayed ? { replayed: true } : {}),
    ...(mapId ? { mapId } : {}),
  };
  if (response.result !== 'applied') {
    return { ...common, ok: false, code: response.code ?? response.result };
  }
  return { ...common, ok: true, ...(response.code ? { code: response.code } : {}) };
}
