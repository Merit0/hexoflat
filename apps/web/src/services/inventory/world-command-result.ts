import type { ClientEngagement } from '@hexoflat/engine/squads/engagement';
import type { DomainEvent } from '@hexoflat/engine/commands/types';
import type { TileDiff } from '@hexoflat/engine/world/tile-diff';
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
  tileDiffs: TileDiff[];
  events: DomainEvent[];
  effects: WorldEffect[];
  engagement: ClientEngagement | null;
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
    tileDiffs: [],
    events: [],
    effects: [],
    engagement: null,
    steps: [],
    serverNowMs: null,
    ...(mapId ? { mapId } : {}),
  };
}
