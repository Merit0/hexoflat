import { upcastDimensionVocabulary } from '../dimensions/upcast-vocabulary';
import { upcastTokenIdentities } from '../inventory/upcast-token-identities';
import { upcastTokenSprites } from '../tokens/upcast-token-sprite';
import { upcastUniqueInstances } from '../tokens/upcast-unique-instance';
import type { z } from 'zod';
import { emptyInventoryState, inventoryStateSchema } from '../inventory/inventory-state';
import type { InventoryState } from '../inventory/inventory-state';
import { upcastInventoryTokens } from '../inventory/upcast-item-tokens';
import { gameDayAt } from '../game-day/game-day';
import type { TAggregateKind } from './aggregate-kinds';
import { createKnowledgeState } from '../knowledge/state';
import { emptyQuestLog } from '../quests/quest-log-state';
import { emptyListings } from '../trade/listing-state';
import { emptyProgressState, progressStateSchema, type ProgressState } from './progress-state';
import { tradersForClient } from '../trade/trader-view';
import { expireUniqueBuyback } from '../trade/unique-buyback';
import type { DelveAccessConfig } from '../delves/delve-access';
import { projectDelves } from '../delves/delve-projection';
import { upcastDelves } from '../delves/upcast-delves';
import { upcastGenerationFog } from '../delves/upcast-generation-fog';
import { upcastGenerationKeys } from '../delves/upcast-generation-keys';
import { projectEffortChallenge } from '../effort/effort-projection';
import { projectQuestBoard } from '../quests/quest-board-projection';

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
  upcasters: Record<number, (old: unknown, ctx: { heroId: string }) => unknown>;
  createInitial(ctx: { heroId: string }): TState;
  project(state: TState, server: AggregateServerState, now: number): unknown;
}

const inventoryDefinition: IAggregateDefinition<InventoryState> = {
  kind: 'inventory',
  schemaVersion: 6,
  schema: inventoryStateSchema as unknown as z.ZodType<InventoryState>,
  upcasters: {
    1: upcastInventoryTokens,
    2: upcastTokenIdentities,
    3: upcastDimensionVocabulary,
    4: upcastTokenSprites,
    5: upcastUniqueInstances,
  },
  createInitial: ({ heroId }) => emptyInventoryState(heroId),
  project: (state) => state,
};

const LEGACY_GRAVE_EXIT_REWARD = 'grave-exit-warning-acknowledged';

const progressDefinition: IAggregateDefinition<ProgressState> = {
  kind: 'progress',
  schemaVersion: 17,
  schema: progressStateSchema,
  upcasters: {
    1: (old, { heroId }) => ({
      ...(old as object),
      knowledge: createKnowledgeState(heroId),
      presence: null,
      steps: 0,
    }),
    2: (old) => ({ ...(old as object), portal: null }),
    3: (old) => ({ ...(old as object), health: { current: 3, bonus: 0, debt: 0 } }),
    4: (old) => ({ ...(old as object), kills: 0 }),
    5: (old) => ({ ...(old as object), trips: 0, traders: {} }),
    6: (old) => ({ ...(old as object), listings: emptyListings() }),
    7: (old) => ({ ...(old as object), quests: emptyQuestLog() }),
    8: (old) => {
      const rewards = (old as { claimedRewards: string[] }).claimedRewards;
      return {
        ...(old as object),
        claimedRewards: rewards.filter((reward) => reward !== LEGACY_GRAVE_EXIT_REWARD),
        graveExitWarningAcknowledged: rewards.includes(LEGACY_GRAVE_EXIT_REWARD),
      };
    },
    9: (old) => ({ ...(old as object), ownedUniques: [] }),
    10: (old) => ({ ...(old as object), paidSteps: 0 }),
    11: upcastDimensionVocabulary,
    12: (old) => {
      const rest = { ...(old as Record<string, unknown>) };
      delete rest.ownedUniques;
      return rest;
    },
    13: (old) => ({ ...(old as object), uniqueBuyback: {} }),
    14: (old) => {
      const rest = { ...(old as Record<string, unknown>) };
      delete rest.sealedUntil;
      return upcastDelves(rest);
    },
    15: (old) => upcastGenerationFog(old as Record<string, unknown>),
    16: (old) => upcastGenerationKeys(old as Record<string, unknown>),
  },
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

export function upcastAggregate<K extends TAggregateKind>(
  kind: K,
  storedVersion: number,
  state: unknown,
  ctx: { heroId: string },
): AggregateStates[K] {
  const definition: IAggregateDefinition<AggregateStates[K]> = AGGREGATES[kind];
  let version = storedVersion;
  let current = state;
  while (version < definition.schemaVersion) {
    const step = definition.upcasters[version];
    if (!step) throw new Error(`No upcaster for ${kind} v${version}`);
    current = step(current, ctx);
    version += 1;
  }
  return definition.schema.parse(current);
}
