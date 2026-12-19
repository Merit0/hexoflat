import { readJournalEvents } from '../db/journal-events';
import { devTokenMint } from '@hexoflat/engine/inventory/apply-stock';
import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { executeProgressCommand } from '@hexoflat/engine/aggregates/execute-progress-command';
import { cellCoordinatesSchema, worldReachSchema } from '@hexoflat/engine/world/server-world';
import { worldReachOf } from '@hexoflat/engine/world/world-walk';
import { hiddenCellsOf } from '@hexoflat/engine/world/hero-sight-reveal';
import {
  heroOf,
  refuse,
  stepWithPayment,
  type WorldRun,
} from '@hexoflat/engine/world/world-commands';
import { projectSquadEvents } from '@hexoflat/engine/world/client-token-events';
import type { KnowledgeCommand } from '@hexoflat/engine/knowledge/commands';
import { battleIdForWorld, trackWorldProgress } from '../world/world.service';
import { coordinateKey } from '@hexoflat/engine/utils/hex-utils';
import { boardView } from '../common/e2e-fixtures';
import {
  PLAYER_COMMAND_AGGREGATES,
  playerCommandAggregate,
  applyQuestFixture,
  applyTraderFixture,
  questFixtureSchema,
  traderFixtureSchema,
  PLAYER_COMMAND_REVISION,
  PLAYER_COMMAND_SCHEMAS,
  consumeItemServerSide,
  emptyProgressState,
  executePlayerCommand,
  revealedCellsOf,
  revealedCellsResponseSchema,
  worldPresenceOf,
  type PlayerCommand,
  grantItemServerSide,
  isPlayerCommandType,
  replaceInventory,
  serverInventoryContext,
  serverQuestContext,
  serverTradeContext,
  type DomainEvent,
  type PlayerAggregates,
  type PlayerCommandOutcome,
  type TAggregateKind,
} from '@hexoflat/engine';
import { emptyInventoryState } from '@hexoflat/engine/inventory/inventory-state';
import { gameDayAt, trackGameDay } from '@hexoflat/engine/game-day/game-day';
import { refillQuestBoard, type QuestBoardContext } from '@hexoflat/engine/quests/quest-board';
import { questOfferFor } from '@hexoflat/engine/quests/quest-board-state';
import { isQuestBoardCommand } from '@hexoflat/engine/quests/quest-commands';
import type { THexobjectKey } from '@hexoflat/engine/registry/hexobjects-registry';
import { DB, type Db } from '../db/db.module';
import { commandJournal, itemLedger } from '../db/schema';
import { HeroesService } from '../heroes/heroes.service';
import {
  createInitialAggregates,
  loadAggregates,
  loadAggregatesForUpdate,
  projectAggregate,
  resetAggregates,
  saveAggregate,
  type LoadedAggregates,
  type Tx,
} from './aggregate-store';
import {
  clearExpeditionBlobs,
  lockExpedition,
  ensureExpedition,
  findActiveExpedition,
} from '../expedition/expedition-store';
import { QuestEntrancePlacementError, reconcileQuestWorld } from '../quests/reconcile-quest-world';
import { questBoardContext } from '../quests/quest-board-context';
import {
  loadWorldDocument,
  readStoredWorldHeader,
  saveWorldDocument,
} from '../world/world-documents';
import { e2eFixturesEnabled } from '../common/e2e-fixtures';
import { ledgerEntriesFor } from './item-ledger';
import {
  MAX_COMMAND_BYTES,
  PlayerCommandEnvelopeSchema,
  PlayerCommandError,
  type HeroSnapshot,
  type PlayerCommandResponse,
  type ProjectedAggregates,
} from './player-command.types';

const playerReachSchema = revealedCellsResponseSchema.extend({ reach: worldReachSchema });
const fogEventSchema = z.object({
  mapId: z.string(),
  coords: z.array(cellCoordinatesSchema),
});

type PlayerResponse = PlayerCommandResponse & Partial<z.infer<typeof playerReachSchema>>;
type ReachChange = { kind: 'equip' } | { kind: 'step'; command: KnowledgeCommand };

function reachChangeOf(command: PlayerCommand): ReachChange | undefined {
  switch (command.type) {
    case 'MOVE_ITEM':
    case 'AUTO_PLACE_ITEM':
    case 'DEV_SET_INVENTORY':
      return { kind: 'equip' };
    case 'KNOWLEDGE':
      return command.payload.action.kind === 'step' ? { kind: 'step', command } : undefined;
  }
  return undefined;
}

async function reachWorld(tx: Tx, expeditionId: string, mover: PlayerAggregates, now: number) {
  const presence = worldPresenceOf(mover.progress);
  if (!presence) return null;
  return loadWorldDocument(tx, {
    expeditionId,
    heroId: mover.progress.knowledge.heroId,
    mapId: presence.mapId,
    presence,
    now,
  });
}

function playerReach(
  world: NonNullable<Awaited<ReturnType<typeof reachWorld>>>,
  mover: PlayerAggregates,
  hidden: ReadonlySet<string>,
) {
  return playerReachSchema.parse({
    reach: worldReachOf(world, mover),
    revealed: revealedCellsOf(world, hidden, boardView()),
  });
}

function knowledgeStep(run: WorldRun, command: KnowledgeCommand) {
  const { action } = command.payload;
  const hero = heroOf(run);
  if (!hero || action.kind !== 'step' || !action.target) return refuse('INVALID_STEP');
  return stepWithPayment(run, hero, action.target, (progress) =>
    executeProgressCommand(progress, command, false, run.inventory),
  );
}

function replayedReveal(events: DomainEvent[], mapId: string | undefined) {
  const fog = events.find(({ type }) => type === 'FOG_REVEALED');
  if (!fog) return new Set<string>();
  const { mapId: board, coords } = fogEventSchema.parse(fog.payload);
  return new Set(board === mapId ? coords.map(coordinateKey) : []);
}

interface LockedRun {
  userId: string;
  heroId: string;
  commandId: string;
  commandType: string;
  payload: unknown;
  aggregateKind: TAggregateKind;
  expectedRevision: number | null;
  kinds: readonly TAggregateKind[];
  run: (
    aggregates: PlayerAggregates,
    loaded: LoadedAggregates,
    now: number,
    board: QuestBoardContext | undefined,
  ) => PlayerCommandOutcome;
  blockedBy?: (tx: Tx, loaded: LoadedAggregates) => Promise<string | null>;
  reach?: { expeditionId: string | null; change: ReachChange };
}

async function battleOpen(tx: Tx, expeditionId: string, loaded: LoadedAggregates) {
  const mapId = loaded.progress?.state.presence?.mapId;
  if (!mapId) return null;
  const held = await readStoredWorldHeader(tx, expeditionId, mapId);
  return held?.battleId && !held.stale ? 'BATTLE_OPEN' : null;
}

function projectAll(loaded: LoadedAggregates): ProjectedAggregates {
  const projected: ProjectedAggregates = {};
  for (const kind of Object.keys(loaded) as TAggregateKind[]) {
    const entry = loaded[kind];
    if (entry) Object.assign(projected, { [kind]: projectAggregate(entry) });
  }
  return projected;
}

function rngSeedOf(loaded: LoadedAggregates): string {
  const seed = loaded.progress?.serverState.rngSeed;
  if (!seed) throw new Error('Progress has no rngSeed');
  return seed;
}

function asAggregates(heroId: string, loaded: LoadedAggregates): PlayerAggregates {
  return {
    inventory: loaded.inventory?.state ?? emptyInventoryState(heroId),
    progress: loaded.progress?.state ?? emptyProgressState(heroId),
  };
}

@Injectable()
export class PlayerCommandService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(HeroesService) private readonly heroes: HeroesService,
  ) {}

  async snapshot(userId: string, heroId: string): Promise<HeroSnapshot> {
    const hero = await this.heroes.findOwned(heroId, userId);
    if (!hero) throw new PlayerCommandError('FORBIDDEN');
    await createInitialAggregates(this.db, heroId);
    return { heroId, aggregates: projectAll(await loadAggregates(this.db, heroId)) };
  }

  async execute(userId: string, raw: unknown): Promise<PlayerResponse> {
    if (JSON.stringify(raw ?? null).length > MAX_COMMAND_BYTES) {
      throw new PlayerCommandError('PAYLOAD_TOO_LARGE');
    }
    const envelope = PlayerCommandEnvelopeSchema.safeParse(raw);
    if (!envelope.success) throw new PlayerCommandError('INVALID_ENVELOPE');
    const { commandId, heroId, aggregate, expectedRevision, command: sent } = envelope.data;

    if (!isPlayerCommandType(sent.type)) throw new PlayerCommandError('UNKNOWN_COMMAND');
    const hero = await this.heroes.findOwned(heroId, userId);
    if (!hero) throw new PlayerCommandError('FORBIDDEN');

    const parsed = PLAYER_COMMAND_SCHEMAS[sent.type].safeParse(sent);
    if (!parsed.success) throw new PlayerCommandError('INVALID_COMMAND');
    const command = parsed.data;
    const kinds = PLAYER_COMMAND_AGGREGATES[command.type];
    if (command.payload.heroId !== heroId) throw new PlayerCommandError('FORBIDDEN');
    if (aggregate !== playerCommandAggregate(command.type))
      throw new PlayerCommandError('AGGREGATE_MISMATCH');
    const revisionRule = PLAYER_COMMAND_REVISION[command.type];
    if (
      revisionRule === 'aggregate' &&
      (command.payload as { revision: number }).revision !== expectedRevision
    ) {
      throw new PlayerCommandError('INVALID_COMMAND');
    }

    const devGrantAllowed = e2eFixturesEnabled();
    const guarded =
      (command.type !== 'KNOWLEDGE' && kinds.includes('inventory')) ||
      command.type === 'DEV_SET_HEALTH' ||
      command.type === 'SHOP_REFRESH' ||
      isQuestBoardCommand(command.type);
    const change = reachChangeOf(command);
    const expeditionId = change
      ? await findActiveExpedition(this.db, heroId)
      : guarded
        ? await ensureExpedition(this.db, userId, heroId)
        : null;
    return this.db.transaction((tx) =>
      this.runLocked(tx, {
        userId,
        heroId,
        commandId,
        commandType: command.type,
        payload: command.payload,
        aggregateKind: aggregate,
        expectedRevision,
        kinds,
        reach: change ? { expeditionId, change } : undefined,
        blockedBy:
          guarded && expeditionId
            ? (locked, loaded) => battleOpen(locked, expeditionId, loaded)
            : undefined,
        run: (aggregates, loaded, now, board) =>
          executePlayerCommand(aggregates, command, {
            devGrantAllowed,
            inventory: serverInventoryContext(aggregates.progress.presence),
            rngSeed: loaded.progress?.serverState.rngSeed,
            ...(command.type.startsWith('SHOP_')
              ? {
                  trade: {
                    ...serverTradeContext(aggregates.progress.presence, rngSeedOf(loaded)),
                    dayId: gameDayAt(aggregates.progress.day, now).day.id,
                  },
                }
              : {}),
            ...(command.type.startsWith('QUEST_')
              ? {
                  quest: {
                    ...serverQuestContext(aggregates.progress.presence),
                    dayId: gameDayAt(aggregates.progress.day, now).day.id,
                    board,
                  },
                }
              : {}),
          }),
      }),
    );
  }

  async resetHero(userId: string, heroId: string): Promise<HeroSnapshot> {
    const hero = await this.heroes.findOwned(heroId, userId);
    if (!hero) throw new PlayerCommandError('FORBIDDEN');
    if (process.env.NODE_ENV === 'production' && !hero.isSandbox) {
      throw new PlayerCommandError('FORBIDDEN');
    }
    return this.db.transaction(async (tx) => {
      await clearExpeditionBlobs(tx, heroId);
      const { revision, previousInventory, fresh } = await resetAggregates(tx, heroId);
      const events = previousInventory
        ? replaceInventory(previousInventory, {
            heroId,
            revision: previousInventory.revision,
            inventory: fresh,
          }).events
        : [];
      await tx.insert(commandJournal).values({
        commandId: randomUUID(),
        userId,
        heroId,
        aggregateKind: 'inventory',
        commandType: 'DEV_RESET_HERO',
        payload: {},
        expectedRevision: null,
        result: 'applied',
        reason: null,
        events,
        newRevision: revision,
      });
      const entries = previousInventory ? ledgerEntriesFor(events, previousInventory) : [];
      if (entries.length > 0) {
        await tx.insert(itemLedger).values(
          entries.map((entry) => ({
            heroId,
            commandId: randomUUID(),
            ...entry,
            reason: 'dev_reset',
          })),
        );
      }
      return { heroId, aggregates: projectAll(await loadAggregates(tx, heroId)) };
    });
  }

  async traderFixture(
    userId: string,
    heroId: string,
    raw: unknown,
  ): Promise<{ aggregates: ProjectedAggregates }> {
    if (!e2eFixturesEnabled()) throw new PlayerCommandError('FORBIDDEN');
    const fixture = traderFixtureSchema.safeParse(raw);
    if (!fixture.success) throw new PlayerCommandError('INVALID_COMMAND');
    const hero = await this.heroes.findOwned(heroId, userId);
    if (!hero) throw new PlayerCommandError('FORBIDDEN');
    return this.db.transaction(async (tx) => {
      await createInitialAggregates(tx, heroId);
      const loaded = await loadAggregatesForUpdate(tx, heroId, ['progress']);
      const progress = loaded.progress;
      if (!progress) throw new Error(`Hero ${heroId} has no progress aggregate`);
      const next = applyTraderFixture(progress.state, rngSeedOf(loaded), fixture.data);
      if (!next) throw new PlayerCommandError('INVALID_COMMAND');
      const revision = await saveAggregate(tx, heroId, 'progress', progress.revision, next);
      await tx.insert(commandJournal).values({
        commandId: randomUUID(),
        userId,
        heroId,
        aggregateKind: 'progress',
        commandType: 'DEV_TRADER_FIXTURE',
        payload: fixture.data,
        expectedRevision: null,
        result: 'applied',
        reason: null,
        events: [],
        newRevision: revision,
      });
      return { aggregates: { progress: projectAggregate({ ...progress, revision, state: next }) } };
    });
  }

  async questFixture(
    userId: string,
    heroId: string,
    raw: unknown,
  ): Promise<{ aggregates: ProjectedAggregates }> {
    if (!e2eFixturesEnabled()) throw new PlayerCommandError('FORBIDDEN');
    const fixture = questFixtureSchema.safeParse(raw);
    if (!fixture.success) throw new PlayerCommandError('INVALID_COMMAND');
    const hero = await this.heroes.findOwned(heroId, userId);
    if (!hero) throw new PlayerCommandError('FORBIDDEN');
    return this.db.transaction(async (tx) => {
      await createInitialAggregates(tx, heroId);
      const loaded = await loadAggregatesForUpdate(tx, heroId, ['progress']);
      const progress = loaded.progress;
      if (!progress) throw new Error(`Hero ${heroId} has no progress aggregate`);
      const next = applyQuestFixture(progress.state, fixture.data);
      if (!next) throw new PlayerCommandError('INVALID_COMMAND');
      const revision = await saveAggregate(tx, heroId, 'progress', progress.revision, next);
      await tx.insert(commandJournal).values({
        commandId: randomUUID(),
        userId,
        heroId,
        aggregateKind: 'progress',
        commandType: 'DEV_QUEST_FIXTURE',
        payload: fixture.data,
        expectedRevision: null,
        result: 'applied',
        reason: null,
        events: [],
        newRevision: revision,
      });
      return { aggregates: { progress: projectAggregate({ ...progress, revision, state: next }) } };
    });
  }

  async consumeItem(
    userId: string,
    heroId: string,
    key: THexobjectKey,
    amount: number,
    commandId: string = randomUUID(),
  ): Promise<PlayerCommandResponse> {
    return this.serverStock(userId, heroId, commandId, 'CONSUME_ITEM', { key, amount }, (a) =>
      consumeItemServerSide(a.inventory, key, amount),
    );
  }

  async grantItem(
    userId: string,
    heroId: string,
    key: THexobjectKey,
    amount: number,
    source: 'pickup' | 'loot' | 'reward' | 'dev',
    commandId: string = randomUUID(),
  ): Promise<PlayerCommandResponse> {
    return this.serverStock(userId, heroId, commandId, 'GRANT_ITEM', { key, amount, source }, (a) =>
      grantItemServerSide(
        a.inventory,
        key,
        amount,
        source,
        source === 'dev' ? { mint: devTokenMint(a.inventory) } : undefined,
      ),
    );
  }

  private serverStock(
    userId: string,
    heroId: string,
    commandId: string,
    commandType: string,
    payload: unknown,
    run: (aggregates: PlayerAggregates) => PlayerCommandOutcome,
  ): Promise<PlayerCommandResponse> {
    return this.db.transaction((tx) =>
      this.runLocked(tx, {
        userId,
        heroId,
        commandId,
        commandType,
        payload,
        aggregateKind: 'inventory',
        expectedRevision: null,
        kinds: ['inventory'],
        run,
      }),
    );
  }

  private async runLocked(tx: Tx, input: LockedRun): Promise<PlayerResponse> {
    const { userId, heroId, commandId, kinds, reach } = input;
    const questExpedition = input.commandType.startsWith('QUEST_')
      ? await ensureExpedition(tx, userId, heroId)
      : null;
    const lockedExpedition = questExpedition ?? reach?.expeditionId;
    if (lockedExpedition) await lockExpedition(tx, lockedExpedition);
    await createInitialAggregates(tx, heroId);
    const loaded = await loadAggregatesForUpdate(tx, heroId, kinds);

    const [prior] = await tx
      .select()
      .from(commandJournal)
      .where(eq(commandJournal.commandId, commandId))
      .limit(1);
    if (prior) {
      if (
        prior.heroId !== heroId ||
        prior.userId !== userId ||
        prior.aggregateKind !== input.aggregateKind ||
        prior.commandType !== input.commandType
      ) {
        throw new PlayerCommandError('FORBIDDEN');
      }
      const events = readJournalEvents(prior.events);
      const mover = asAggregates(heroId, loaded);
      const current =
        reach?.expeditionId && prior.result === 'applied'
          ? await reachWorld(tx, reach.expeditionId, mover, Date.now())
          : null;
      return {
        commandId,
        result: prior.result,
        ...(prior.reason ? { code: prior.reason } : {}),
        replayed: true,
        events,
        ...(current ? playerReach(current, mover, replayedReveal(events, current.mapId)) : {}),
        aggregates: projectAll(loaded),
      };
    }

    const journal = (
      result: 'applied' | 'rejected' | 'conflict',
      events: DomainEvent[],
      reason: string | null,
      newRevision: number | null,
    ) =>
      tx.insert(commandJournal).values({
        commandId,
        userId,
        heroId,
        aggregateKind: input.aggregateKind,
        commandType: input.commandType,
        payload: input.payload,
        expectedRevision: input.expectedRevision,
        result,
        reason,
        events,
        newRevision,
      });

    const primary = loaded[input.aggregateKind];
    if (!primary) throw new Error(`Hero ${heroId} has no ${input.aggregateKind} aggregate`);
    if (input.expectedRevision !== null && primary.revision !== input.expectedRevision) {
      await journal('conflict', [], 'REVISION_CONFLICT', null);
      return {
        commandId,
        result: 'conflict',
        code: 'REVISION_CONFLICT',
        events: [],
        aggregates: projectAll(loaded),
      };
    }

    const reject = async (
      code: string,
      events: DomainEvent[] = [],
    ): Promise<PlayerCommandResponse> => {
      await journal('rejected', events, code, null);
      return {
        commandId,
        result: 'rejected',
        code,
        events,
        aggregates: projectAll(loaded),
      };
    };
    const blocked = await input.blockedBy?.(tx, loaded);
    if (blocked) return reject(blocked);

    const now = Date.now();
    const beforeProgress = loaded.progress?.state;
    const boardCommand = isQuestBoardCommand(input.commandType);
    const board =
      questExpedition &&
      loaded.progress &&
      (boardCommand || (input.commandType === 'QUEST_CLAIM' && beforeProgress?.quests.board))
        ? await questBoardContext(tx, questExpedition, loaded.progress)
        : undefined;
    const before = asAggregates(heroId, loaded);
    const expeditionId = reach?.expeditionId;
    let current = expeditionId ? await reachWorld(tx, expeditionId, before, now) : null;
    const change = reach?.change;
    const hidden =
      current && change?.kind === 'step' ? hiddenCellsOf(current.map) : new Set<string>();
    let outcome: PlayerCommandOutcome;
    if (change?.kind === 'step') {
      if (!current || !expeditionId) return reject('INVALID_STEP');
      const moved = knowledgeStep({ ...before, world: current, heroId, now }, change.command);
      if (!moved.ok) return reject(moved.code, moved.events);
      const stepped = trackWorldProgress(before.progress, moved, now);
      current = stepped.world;
      await saveWorldDocument(tx, expeditionId, current);
      outcome = {
        ok: true,
        changed: { progress: stepped.progress },
        events: projectSquadEvents(stepped.events, {
          battleId: battleIdForWorld(current, stepped.events),
          visibleSquadIds: [],
        }),
      };
    } else {
      outcome = input.run(before, loaded, now, board);
    }
    if (!outcome.ok) return reject(outcome.code, outcome.events);
    if (beforeProgress && change?.kind !== 'step' && !input.commandType.startsWith('DEV_')) {
      const progress = outcome.changed.progress ?? beforeProgress;
      const tracked = trackGameDay(beforeProgress, { progress, events: outcome.events }, now);
      const final = board ? refillQuestBoard(beforeProgress, tracked, now, board) : tracked;
      if (final.progress !== progress) outcome.changed.progress = final.progress;
      outcome.events = final.events;
    }
    const next = outcome.changed.progress;
    if (questExpedition && next && beforeProgress?.quests.active !== next.quests.active) {
      const accepted = outcome.events.find((event) => event.type === 'QUEST_ACCEPTED');
      const questId = (accepted?.payload as { questId: string } | undefined)?.questId;
      const placement =
        questId && questOfferFor(next.quests, questId)?.definition.mapObjectPlacement;
      try {
        if (placement) {
          // A refused placement must discard all world writes before journaling the refusal.
          await tx.transaction((attempt) =>
            reconcileQuestWorld(attempt, questExpedition, next, now, questId),
          );
        } else {
          await reconcileQuestWorld(tx, questExpedition, next, now);
        }
      } catch (error) {
        if (!(error instanceof QuestEntrancePlacementError)) throw error;
        return reject(error.code, [
          {
            type: 'QUEST_REJECTED',
            payload: { heroId, questId, reason: error.code },
          },
        ]);
      }
    }
    const changedKinds = (Object.keys(outcome.changed) as TAggregateKind[]).filter(
      (kind) => outcome.changed[kind] !== undefined,
    );
    const aggregates: ProjectedAggregates = {};
    for (const kind of changedKinds) {
      const before = loaded[kind];
      if (!before) throw new Error(`Hero ${heroId} has no ${kind} aggregate`);
      const revision = await saveAggregate(
        tx,
        heroId,
        kind,
        before.revision,
        outcome.changed[kind] as never,
      );
      Object.assign(aggregates, {
        [kind]: projectAggregate({ ...before, revision, state: outcome.changed[kind] as never }),
      });
    }

    if (outcome.changed.inventory && loaded.inventory) {
      const entries = ledgerEntriesFor(outcome.events, loaded.inventory.state);
      if (entries.length > 0) {
        await tx
          .insert(itemLedger)
          .values(entries.map((entry) => ({ heroId, commandId, ...entry })));
      }
    }

    const primaryAfter = aggregates[input.aggregateKind];
    if (boardCommand && loaded.progress) aggregates.progress ??= projectAggregate(loaded.progress);
    await journal('applied', outcome.events, null, primaryAfter?.revision ?? primary.revision);
    return {
      commandId,
      result: 'applied',
      events: outcome.events,
      aggregates,
      ...(current
        ? playerReach(
            current,
            {
              progress: outcome.changed.progress ?? before.progress,
              inventory: outcome.changed.inventory ?? before.inventory,
            },
            hidden,
          )
        : {}),
    };
  }
}
