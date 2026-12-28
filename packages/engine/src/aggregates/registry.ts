import type { z } from 'zod';
import { emptyInventoryState, inventoryStateSchema } from '../inventory/inventory-state';
import type { InventoryState } from '../inventory/inventory-state';
import { gameDayAt } from '../game-day/game-day';
import type { TAggregateKind } from './aggregate-kinds';
import { emptyProgressState, progressStateSchema, type ProgressState } from './progress-state';
import { tradersForClient } from '../trade/trader-view';
import { expireUniqueBuyback } from '../trade/unique-buyback';
import type { DelveAccessConfig } from '../delves/delve-access';
import { projectDelves } from '../delves/delve-projection';
import { projectEffortChallenge } from '../effort/effort-projection';
import { projectQuestBoard } from '../quests/quest-board-projection';
import { SaveDocumentInvalidError, SaveFormatUnsupportedError } from '../world/save-document-error';

export interface AggregateServerState {
  rngSeed?: string;
  delveAccess?: DelveAccessConfig;
}

function projectProgress(state: ProgressState, server: AggregateServerState, now: number) {
  if (!server.rngSeed) throw new Error(`Progress of ${state.knowledge.heroId} has no rngSeed`);
  const { active, done, placementActivations } = state.quests;
  const quests = { active, done, ...(placementActivations ? { placementActivations } : {}) };
  const questBoard = projectQuestBoard(state.quests);
  const { day } = gameDayAt(state.day, now);
  const visible = { ...state };
  delete visible.heroPortal;
  delete visible.delves;
  delete visible.effort;
  const effortChallenge = projectEffortChallenge(state);
  return {
    ...visible,
    delveEntrances: projectDelves(state.delves, day.id, state.presence?.mapId, server.delveAccess),
    quests,
    uniqueBuyback: expireUniqueBuyback(state.uniqueBuyback, day.id).held,
    traders: tradersForClient(state, server.rngSeed),
    ...(questBoard ? { questBoard } : {}),
    ...(effortChallenge ? { effortChallenge } : {}),
  };
}

export interface IAggregateDefinition<TState> {
  kind: TAggregateKind;
  schemaVersion: number;
  schema: z.ZodType<TState>;
  createInitial(ctx: { heroId: string }): TState;
  project(state: TState, server: AggregateServerState, now: number): unknown;
}

const inventoryDefinition: IAggregateDefinition<InventoryState> = {
  kind: 'inventory',
  schemaVersion: 7,
  schema: inventoryStateSchema as unknown as z.ZodType<InventoryState>,
  createInitial: ({ heroId }) => emptyInventoryState(heroId),
  project: (state) => state,
};

const progressDefinition: IAggregateDefinition<ProgressState> = {
  kind: 'progress',
  schemaVersion: 21,
  schema: progressStateSchema,
  createInitial: ({ heroId }) => emptyProgressState(heroId),
  project: projectProgress,
};

export interface AggregateStates {
  inventory: InventoryState;
  progress: ProgressState;
}

export const AGGREGATES: { [K in TAggregateKind]: IAggregateDefinition<AggregateStates[K]> } = {
  inventory: inventoryDefinition,
  progress: progressDefinition,
};

export function readAggregate<K extends TAggregateKind>(
  kind: K,
  storedVersion: unknown,
  state: unknown,
): AggregateStates[K] {
  const definition: IAggregateDefinition<AggregateStates[K]> = AGGREGATES[kind];
  if (storedVersion !== definition.schemaVersion)
    throw new SaveFormatUnsupportedError(storedVersion);
  const parsed = definition.schema.safeParse(state);
  if (!parsed.success) throw new SaveDocumentInvalidError(kind, parsed.error);
  return parsed.data;
}
