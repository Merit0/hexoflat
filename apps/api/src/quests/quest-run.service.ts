import { readJournalEvents } from '../db/journal-events';
import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import {
  QUEST_RUN_COMMAND_SCHEMAS,
  questEntranceFor,
  executeQuestRunCommand,
  isQuestRunCommandType,
  parseQuestRunDoc,
  projectQuestRunDoc,
  type DomainEvent,
  type Presence,
  type ProgressState,
  type QuestProjection,
  type QuestRunDoc,
  type SeekerEntrance,
} from '@hexoflat/engine';
import { CAMP_LOCATION, isDelveLocation } from '@hexoflat/engine/registry/location-key';
import { trackGameDay } from '@hexoflat/engine/game-day/game-day';
import { refillQuestBoard } from '@hexoflat/engine/quests/quest-board';
import { questDefinitionFor } from '@hexoflat/engine/quests/quest-lookup';
import { standOnQuestBoard } from '@hexoflat/engine/quests/seeker-board';
import { presenceOn } from '@hexoflat/engine/world/board-arrival';
import { DB, type Db } from '../db/db.module';
import { commandJournal, itemLedger } from '../db/schema';
import {
  deleteServerDocument,
  ensureExpedition,
  expeditionSeed,
  lockExpedition,
  readServerDocument,
  writeServerDocument,
} from '../expedition/expedition-store';
import { HeroesService } from '../heroes/heroes.service';
import { gameBoardsOf, loadWorldDocument, readStoredWorldHeader } from '../world/world-documents';
import { readWorldIndex } from '../world/world-index';
import { returnCellOf } from '../world/hero-place';
import {
  createInitialAggregates,
  loadAggregatesForUpdate,
  projectAggregate,
  saveAggregate,
  type Tx,
} from '../player/aggregate-store';
import { ledgerEntriesFor } from '../player/item-ledger';
import {
  MAX_COMMAND_BYTES,
  PlayerCommandEnvelopeSchema,
  PlayerCommandError,
  type ProjectedAggregates,
} from '../player/player-command.types';
import { questBoardContext } from './quest-board-context';
import { reconcileQuestWorld } from './reconcile-quest-world';

export const QUEST_RUN_KEY = 'srv-quest';

export interface QuestRunResponse {
  commandId: string;
  result: 'applied' | 'rejected' | 'conflict';
  code?: string;
  replayed?: boolean;
  events: DomainEvent[];
  quest: QuestProjection | null;
  aggregates: ProjectedAggregates;
}

async function readDoc(tx: Tx, expeditionId: string): Promise<QuestRunDoc | null> {
  const raw = await readServerDocument(tx, expeditionId, QUEST_RUN_KEY);
  return raw === null ? null : parseQuestRunDoc(raw);
}

async function battleOpen(
  tx: Tx,
  expeditionId: string,
  mapId: string | undefined,
): Promise<boolean> {
  if (!mapId) return false;
  const held = await readStoredWorldHeader(tx, expeditionId, mapId);
  return !!held?.battleId && !held.stale;
}

async function entranceOf(
  tx: Tx,
  expeditionId: string,
  heroId: string,
  progress: ProgressState,
  questId: string,
  now: number,
): Promise<SeekerEntrance | null> {
  const { presence } = progress;
  if (!presence) return null;
  const world = await loadWorldDocument(tx, {
    expeditionId,
    heroId,
    mapId: presence.mapId,
    now,
    presence,
    delves: progress.delves,
  });
  if (!world || isDelveLocation(world.locationKey)) return null;
  const definition = questDefinitionFor(progress.quests, questId);
  if (!definition) return null;
  return questEntranceFor(world, questId, { [questId]: definition });
}

async function campPlace(
  tx: Tx,
  expeditionId: string,
  heroId: string,
  progress: ProgressState,
  now: number,
): Promise<Presence | null> {
  const mapId = (await readWorldIndex(tx, expeditionId)).surface.camping;
  const { presence } = progress;
  const camp = mapId
    ? await loadWorldDocument(tx, { expeditionId, heroId, mapId, now, presence })
    : null;
  const coordinates = camp ? returnCellOf(gameBoardsOf(tx), heroId, camp) : null;
  return camp && coordinates
    ? { locationKey: CAMP_LOCATION, mapId: camp.mapId, coordinates }
    : null;
}

@Injectable()
export class QuestRunService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(HeroesService) private readonly heroes: HeroesService,
  ) {}

  async snapshot(userId: string, heroId: string): Promise<{ quest: QuestProjection | null }> {
    const hero = await this.heroes.findOwned(heroId, userId);
    if (!hero) throw new PlayerCommandError('FORBIDDEN');
    const expeditionId = await ensureExpedition(this.db, userId, heroId);
    return this.db.transaction(async (tx) => {
      const doc = await readDoc(tx, expeditionId);
      if (!doc || doc.suspended) return { quest: null };
      const hero = standOnQuestBoard(gameBoardsOf(tx), doc, heroId);
      return { quest: { ...projectQuestRunDoc(doc), position: presenceOn(hero).coordinates } };
    });
  }

  async execute(userId: string, raw: unknown): Promise<QuestRunResponse> {
    if (JSON.stringify(raw ?? null).length > MAX_COMMAND_BYTES) {
      throw new PlayerCommandError('PAYLOAD_TOO_LARGE');
    }
    const envelope = PlayerCommandEnvelopeSchema.safeParse(raw);
    if (!envelope.success) throw new PlayerCommandError('INVALID_ENVELOPE');
    const { commandId, heroId, aggregate, expectedRevision, command: sent } = envelope.data;
    if (!isQuestRunCommandType(sent.type)) throw new PlayerCommandError('UNKNOWN_COMMAND');
    if (aggregate !== 'progress') throw new PlayerCommandError('AGGREGATE_MISMATCH');
    const hero = await this.heroes.findOwned(heroId, userId);
    if (!hero) throw new PlayerCommandError('FORBIDDEN');
    const parsed = QUEST_RUN_COMMAND_SCHEMAS[sent.type].safeParse(sent);
    if (!parsed.success) throw new PlayerCommandError('INVALID_COMMAND');
    const command = parsed.data;
    if (command.payload.heroId !== heroId) throw new PlayerCommandError('FORBIDDEN');

    const expeditionId = await ensureExpedition(this.db, userId, heroId);
    return this.db.transaction(async (tx) => {
      await lockExpedition(tx, expeditionId);
      await createInitialAggregates(tx, heroId);
      const loaded = await loadAggregatesForUpdate(tx, heroId, ['progress', 'inventory']);
      const progress = loaded.progress;
      const inventory = loaded.inventory;
      if (!progress || !inventory) throw new Error(`Hero ${heroId} has no aggregates`);
      const doc = await readDoc(tx, expeditionId);

      const [prior] = await tx
        .select()
        .from(commandJournal)
        .where(eq(commandJournal.commandId, commandId))
        .limit(1);
      const respond = (
        result: QuestRunResponse['result'],
        events: DomainEvent[],
        code: string | undefined,
        quest: QuestRunDoc | null,
        state = progress,
        extra: Partial<QuestRunResponse> = {},
        bag: typeof inventory = inventory,
      ): QuestRunResponse => ({
        commandId,
        result,
        ...(code ? { code } : {}),
        events,
        quest: quest && !quest.suspended ? projectQuestRunDoc(quest) : null,
        aggregates: { progress: projectAggregate(state), inventory: projectAggregate(bag) },
        ...extra,
      });
      if (prior) {
        if (
          prior.heroId !== heroId ||
          prior.userId !== userId ||
          prior.aggregateKind !== aggregate ||
          prior.commandType !== command.type
        ) {
          throw new PlayerCommandError('FORBIDDEN');
        }
        return respond(
          prior.result,
          readJournalEvents(prior.events),
          prior.reason ?? undefined,
          doc,
          progress,
          {
            replayed: true,
          },
        );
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
          aggregateKind: 'progress',
          commandType: command.type,
          payload: command.payload,
          expectedRevision,
          result,
          reason,
          events,
          newRevision,
        });

      if (progress.revision !== expectedRevision) {
        await journal('conflict', [], 'REVISION_CONFLICT', null);
        return respond('conflict', [], 'REVISION_CONFLICT', doc);
      }
      if (
        command.type === 'QUEST_ENTER' &&
        (await battleOpen(tx, expeditionId, progress.state.presence?.mapId))
      ) {
        await journal('rejected', [], 'BATTLE_OPEN', null);
        return respond('rejected', [], 'BATTLE_OPEN', doc);
      }

      const now = Date.now();
      const entering = command.type === 'QUEST_ENTER';
      const entrance = entering
        ? await entranceOf(tx, expeditionId, heroId, progress.state, command.payload.questId, now)
        : null;
      if (
        doc?.camp &&
        !doc.suspended &&
        (command.type === 'QUEST_PAUSE' ||
          command.type === 'QUEST_RETURN' ||
          command.type === 'QUEST_GIVE_UP')
      ) {
        await loadWorldDocument(tx, {
          expeditionId,
          heroId,
          mapId: doc.camp.mapId,
          now,
          presence: progress.state.presence,
        });
      }
      const seed = await expeditionSeed(tx, expeditionId);
      const executed = executeQuestRunCommand({
        progress: progress.state,
        doc,
        command,
        entrance,
        camp: entering ? await campPlace(tx, expeditionId, heroId, progress.state, now) : null,
        inventory: inventory.state,
        newSeed: () => `${seed}:quest:${randomUUID()}`,
        newBoardId: () => `seeker:${randomUUID()}`,
        game: gameBoardsOf(tx),
      });
      if (!executed.ok) {
        await journal('rejected', executed.events, executed.code, null);
        return respond('rejected', executed.events, executed.code, doc);
      }
      let outcome = trackGameDay(
        progress.state,
        executed,
        now,
        doc ? { alreadyResolved: doc.run.resolution !== undefined } : undefined,
      );
      if (
        outcome.progress.quests.board &&
        outcome.progress.quests.active.length < progress.state.quests.active.length
      ) {
        const ctx = await questBoardContext(tx, expeditionId, progress);
        outcome = refillQuestBoard(progress.state, outcome, now, ctx);
        await reconcileQuestWorld(tx, expeditionId, outcome.progress, now);
      }

      const revision = await saveAggregate(
        tx,
        heroId,
        'progress',
        progress.revision,
        outcome.progress,
      );
      let bag = inventory;
      if (outcome.inventory && outcome.inventory !== inventory.state) {
        const bagRevision = await saveAggregate(
          tx,
          heroId,
          'inventory',
          inventory.revision,
          outcome.inventory,
        );
        bag = { ...inventory, revision: bagRevision, state: outcome.inventory };
        const entries = ledgerEntriesFor(outcome.events, inventory.state);
        if (entries.length > 0) {
          await tx
            .insert(itemLedger)
            .values(entries.map((entry) => ({ heroId, commandId, ...entry })));
        }
      }
      if (outcome.doc) {
        await writeServerDocument(tx, expeditionId, QUEST_RUN_KEY, JSON.stringify(outcome.doc));
      } else {
        await deleteServerDocument(tx, expeditionId, QUEST_RUN_KEY);
      }
      await journal('applied', outcome.events, null, revision);
      return respond(
        'applied',
        outcome.events,
        undefined,
        outcome.doc,
        { ...progress, revision, state: outcome.progress },
        {},
        bag,
      );
    });
  }
}
