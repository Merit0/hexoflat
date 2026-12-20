import { readJournalEvents } from '../db/journal-events';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { Inject, Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { assertNever } from '@hexoflat/engine/utils/assert-never';
import { hiddenCellsOf } from '@hexoflat/engine/world/hero-sight-reveal';
import { refusedStepWalkSchema, worldReachSchema } from '@hexoflat/engine/world/server-world';
import { walkWorld, type WalkContext } from '@hexoflat/engine/world/world-walk';
import {
  AGGREGATE_KINDS,
  WORLD_COMMAND_SCHEMAS,
  actWorld,
  answerEffortStep,
  installQuestEntrances,
  parseQuestRunDoc,
  battleWorld,
  clientWorldSnapshotSchema,
  cellCoordinatesSchema,
  serverBattleView,
  catalogueBoardSource,
  openBoard,
  isWorldCommandType,
  revealedCellsOf,
  revealedCellsResponseSchema,
  projectEngagementForClient,
  projectWorldSnapshot,
  requestEffortStep,
  serializeWorld,
  worldWalkSchema,
  tickWorld,
  type BattleStep,
  type BattleWorldOutcome,
  type DomainEvent,
  type Presence,
  type ProgressState,
  type ServerWorld,
  type WorldClientHint,
  type PortalRun,
  type TravelRun,
  type WorldEffect,
  type WorldOutcome,
  type WorldPlayerCommand,
  type WorldRun,
  closePortalWorld,
  enterPortalWorld,
  fleePortalWorld,
  enterRefusal,
  relocateFixtureSchema,
  openPortalWorld,
  travelWorld,
  createDelveWorld,
  currentLevelOf,
  enterDelveFixture,
  leaveLostLevel,
  homeOf,
  journeyOf,
  type WorldFinders,
} from '@hexoflat/engine';
import { trackGameDay } from '@hexoflat/engine/game-day/game-day';
import {
  CAMP_LOCATION,
  LOCATION_DIMENSIONS,
  isDelveLocation,
  isSurfaceLocation,
  mainBoardOf,
  type LocationKey,
  type SurfaceLocationKey,
} from '@hexoflat/engine/registry/location-key';
import { BATTLE_RULES, type BattleRules } from '@hexoflat/engine/battle/battle-content';
import { applyBattleFixture, battleFixtureSchema } from '@hexoflat/engine/battle/battle-fixtures';
import {
  applyWorldFixture,
  delveSeedFixtureSchema,
  pinDelveSeed,
  worldFixtureSchema,
} from '@hexoflat/engine/world/world-fixtures';
import { resetDelvesWorld } from '@hexoflat/engine/world/reset-delves-world';
import { mapRefusal } from '@hexoflat/engine/world/map-guard';
import { battleBoardMapId } from '@hexoflat/engine/battle/battle-field';
import {
  projectSquadEvents,
  projectTokenEvents,
  visibleTokenSpots,
  type ClientTokenEvent,
  type SquadEventProjection,
} from '@hexoflat/engine/world/client-token-events';
import { presenceOn } from '@hexoflat/engine/world/board-arrival';
import { readDevDelveAccess } from '../common/dev-delve-access';
import { boardView, e2eFixturesEnabled } from '../common/e2e-fixtures';
import { DB, type Db } from '../db/db.module';
import { commandJournal, itemLedger } from '../db/schema';
import {
  ensureExpedition,
  expeditionSeed,
  lockExpedition,
  readServerDocument,
} from '../expedition/expedition-store';
import { HeroesService } from '../heroes/heroes.service';
import type { GameBoards } from '@hexoflat/engine/world/game-boards';
import {
  deleteWorldDocuments,
  gameBoardsOf,
  heroSightOf,
  loadWorldDocument,
  saveWorldDocument,
} from './world-documents';
import {
  mapIdsIn,
  readWorldIndex,
  withDelvesOf,
  writeWorldIndex,
  type WorldIndex,
} from './world-index';
import {
  createInitialAggregates,
  loadAggregates,
  loadAggregatesForUpdate,
  projectAggregate,
  type LoadedAggregate,
  saveAggregate,
  type Tx,
} from '../player/aggregate-store';
import { ledgerEntriesFor } from '../player/item-ledger';
import { publicHeroPlaceOf, standHeroOn } from './hero-place';
import {
  MAX_COMMAND_BYTES,
  PlayerCommandEnvelopeSchema,
  PlayerCommandError,
  type ProjectedAggregates,
} from '../player/player-command.types';

import {
  battleIdForWorld,
  reachOnHeldWorld,
  trackWorldProgress,
  worldEventSource,
} from './world-command-outcome';

const responseAggregateSchema = z.strictObject({
  revision: z.number().int().nonnegative(),
  state: z.unknown(),
});
const responseAggregatesSchema = z.partialRecord(z.enum(AGGREGATE_KINDS), responseAggregateSchema);
const responseBoardSchema = z.strictObject({
  locationKey: clientWorldSnapshotSchema.shape.locationKey,
  world: clientWorldSnapshotSchema,
});

const baseWorldResponseSchema = revealedCellsResponseSchema.extend({
  commandId: z.uuid(),
  result: z.enum(['applied', 'rejected', 'conflict']),
  code: z.string().optional(),
  replayed: z.boolean().optional(),
  events: z.array(z.strictObject({ type: z.string(), payload: z.unknown() })),
  tokenEvents: z.array(z.custom<ClientTokenEvent>()).optional(),
  effects: z.array(z.custom<WorldEffect>()),
  touched: z.array(responseBoardSchema).optional(),
  travel: responseBoardSchema.optional(),
  engagement: clientWorldSnapshotSchema.shape.engagement.optional(),
  serverNowMs: z.number().optional(),
  hero: z
    .strictObject({
      locationKey: z.string(),
      mapId: z.string(),
      coordinates: cellCoordinatesSchema.nullable(),
    })
    .nullable(),
  aggregates: responseAggregatesSchema,
});

const worldReceiptSchema = baseWorldResponseSchema.pick({ hero: true, revealed: true }).extend({
  walk: worldWalkSchema.optional(),
  destinationMapId: z.string().min(1).optional(),
});
const worldOutcomeResponseSchema = baseWorldResponseSchema.extend({
  walk: worldReceiptSchema.shape.walk,
  reach: worldReachSchema,
  steps: z
    .array(
      z.strictObject({
        events: baseWorldResponseSchema.shape.events,
        battle: z.custom<BattleStep['battle']>(),
      }),
    )
    .optional(),
});

const earlyRefusalCodeSchema = z.enum(['QUEST_OPEN', 'MAP_MISMATCH', 'HERO_ELSEWHERE', 'NO_WORLD']);
const noWorldResponseSchema = worldOutcomeResponseSchema.extend({
  hero: z.null(),
  reach: z.never().optional(),
  walk: z.never().optional(),
  steps: z.never().optional(),
  tokenEvents: z.never().optional(),
  touched: z.never().optional(),
  travel: z.never().optional(),
  engagement: z.never().optional(),
  serverNowMs: z.never().optional(),
});
const loadedWorldResponseSchema = worldOutcomeResponseSchema.extend({
  hero: baseWorldResponseSchema.shape.hero.unwrap(),
});
const loadedRefusalSchema = loadedWorldResponseSchema.extend({
  result: z.literal('rejected'),
  code: z.string(),
});
const rejectedWorldResponseSchema = z.union([
  noWorldResponseSchema.extend({ result: z.literal('rejected'), code: earlyRefusalCodeSchema }),
  loadedRefusalSchema
    .extend({ walk: refusedStepWalkSchema, at: cellCoordinatesSchema })
    .refine(({ walk, at }) => isDeepStrictEqual(walk.at, at), {
      path: ['at'],
      error: 'Expected the refused step coordinates on a rejected walk',
    }),
  loadedRefusalSchema.refine(({ walk }) => walk?.stopReason !== 'STEP_REFUSED', {
    path: ['at'],
    error: 'Expected the refused step coordinates on a rejected walk',
  }),
]);

export const worldResponseSchema = z.discriminatedUnion('result', [
  loadedWorldResponseSchema.extend({ result: z.literal('applied') }),
  noWorldResponseSchema.extend({
    result: z.literal('conflict'),
    code: z.literal('REVISION_CONFLICT'),
  }),
  z.looseObject({ result: z.literal('rejected') }).pipe(rejectedWorldResponseSchema),
]);

type WorldOutcomeResponse = z.infer<typeof worldOutcomeResponseSchema>;
type WorldMover = Pick<WorldRun, 'progress' | 'inventory'>;
type WorldResponseDraft = Omit<WorldOutcomeResponse, 'reach'> & {
  current?: WorldMover & { world?: ServerWorld };
  destinationMapId?: string;
};
export type WorldResponse = z.infer<typeof worldResponseSchema>;

function projectWorldResponse(response: WorldOutcomeResponse) {
  const { result, walk } = response;
  return result === 'rejected' && walk?.stopReason === 'STEP_REFUSED'
    ? { ...response, result, walk, at: walk.at }
    : response;
}

const worldFixtureResponseSchema = revealedCellsResponseSchema.extend({
  coordinates: cellCoordinatesSchema,
  route: z.array(cellCoordinatesSchema).optional(),
  found: z
    .array(
      z.strictObject({
        coordinates: cellCoordinatesSchema,
        locked: z.boolean(),
      }),
    )
    .optional(),
  aggregates: responseAggregatesSchema.optional(),
});

class InvalidWorldResponseError extends Error {
  readonly code = 'INVALID_WORLD_RESPONSE';

  constructor(cause: z.ZodError) {
    super('World response failed validation', { cause });
    this.name = 'InvalidWorldResponseError';
  }
}

function parseWorldResponse<T>(schema: z.ZodType<T>, response: unknown): T {
  const validated = schema.safeParse(response);
  if (!validated.success) throw new InvalidWorldResponseError(validated.error);
  return validated.data;
}

const SURFACE_OF_DELVES = mainBoardOf(LOCATION_DIMENSIONS[CAMP_LOCATION]);
const SQUAD_EVENT_PROJECTION = 'SQUAD_EVENT_PROJECTION';
const WORLD_MOVEMENT_RECEIPT = 'WORLD_MOVEMENT_RECEIPT';

function movementOf(run: WorldRun, command: WorldPlayerCommand) {
  const context: WalkContext = {
    view: boardView(),
    completeStep: (before, step) => trackWorldProgress(before, step, run.now),
  };
  switch (command.type) {
    case 'WORLD_MOVE_TO':
      return walkWorld(run, command.payload.target, context);
    case 'ANSWER_EFFORT_STEP':
      return answerEffortStep(run, command.payload, context);
    default:
      return { kind: 'other' } as const;
  }
}

function worldActionOutcome(run: WorldRun, command: WorldPlayerCommand, finders: WorldFinders) {
  switch (command.type) {
    case 'REQUEST_EFFORT_STEP':
      return requestEffortStep(run, command.payload.target);
    case 'WORLD_ACTION': {
      const { heroId, coordinates, actionType, toolKey } = command.payload;
      return actWorld(run, { heroId, coordinates, actionType, toolKey, now: run.now });
    }
    case 'WORLD_PORTAL_OPEN':
      return openPortalWorld(run, command.payload.target);
    case 'WORLD_PORTAL_CLOSE':
      return closePortalWorld({ ...run, ...finders });
    case 'WORLD_TICK':
      return tickWorld(run);
    default:
      throw new Error(`Command ${command.type} does not run as a world action`);
  }
}

function worldOutcomeOf(
  run: WorldRun,
  command: WorldPlayerCommand,
  finders: WorldFinders,
  movement: ReturnType<typeof movementOf>,
  before: ProgressState,
): WorldOutcome {
  switch (movement.kind) {
    case 'walk':
    case 'preWalkRefusal':
    case 'firstStepRefusal':
      return movement;
    case 'withoutWalk':
      return trackWorldProgress(before, movement, run.now);
    case 'other':
      return trackWorldProgress(before, worldActionOutcome(run, command, finders), run.now);
    default:
      return assertNever(movement);
  }
}

interface LoadInput {
  expeditionId: string;
  heroId: string;
  now: number;
  presence: Presence | null;
}

async function loadWorld(tx: Tx, input: LoadInput, mapId: string) {
  const { expeditionId, heroId, now, presence } = input;
  return loadWorldDocument(tx, { expeditionId, heroId, mapId, now, presence });
}

async function saveWorld(tx: Tx, expeditionId: string, world: ServerWorld): Promise<void> {
  await saveWorldDocument(tx, expeditionId, world);
}

async function saveWorlds(
  tx: Tx,
  expeditionId: string,
  worlds: readonly ServerWorld[],
  removed: readonly string[],
): Promise<void> {
  for (const world of worlds) {
    if (!removed.includes(world.mapId)) await saveWorld(tx, expeditionId, world);
  }
  for (const mapId of removed) gameBoardsOf(tx).unload(mapId);
  await deleteWorldDocuments(tx, expeditionId, removed);
}

interface PlaceInput {
  expeditionId: string;
  heroId: string;
  index: WorldIndex;
  progress: ProgressState;
  now: number;
}

async function surfaceWorld(
  tx: Tx,
  input: LoadInput & Pick<PlaceInput, 'index'>,
  locationKey: SurfaceLocationKey,
): Promise<ServerWorld> {
  const { expeditionId, heroId, index } = input;
  const known = index.surface[locationKey];
  const held = known ? await loadWorld(tx, input, known) : null;
  if (held) return held;
  const mapId = randomUUID();
  index.surface[locationKey] = mapId;
  return openBoard(
    catalogueBoardSource(locationKey, mapId, await expeditionSeed(tx, expeditionId)),
    {
      heroId,
      sight: await heroSightOf(tx, heroId),
      game: gameBoardsOf(tx),
    },
  );
}

async function heldLevel(tx: Tx, input: PlaceInput): Promise<ServerWorld | null> {
  const { expeditionId, heroId, progress, now } = input;
  const { presence } = progress;
  if (!isDelveLocation(presence?.locationKey)) return null;
  return loadWorldDocument(tx, {
    expeditionId,
    heroId,
    mapId: presence.mapId,
    now,
    presence,
    delves: progress.delves,
  });
}

const loadInputOf = (input: PlaceInput): LoadInput & Pick<PlaceInput, 'index'> => ({
  expeditionId: input.expeditionId,
  heroId: input.heroId,
  now: input.now,
  index: input.index,
  presence: input.progress.presence,
});

function standIn(progress: ProgressState, world: ServerWorld): void {
  standHeroOn(world);
  progress.presence = publicHeroPlaceOf(world);
}

async function placeHeroIn(
  tx: Tx,
  input: PlaceInput,
  locationKey: LocationKey,
): Promise<ServerWorld | null> {
  const { expeditionId, index, progress } = input;
  const world = isSurfaceLocation(locationKey)
    ? await surfaceWorld(tx, loadInputOf(input), locationKey)
    : await heldLevel(tx, input);
  if (!world) return null;
  standIn(progress, world);
  installQuestEntrances(world, progress);
  await saveWorld(tx, expeditionId, world);
  await writeWorldIndex(tx, expeditionId, index);
  return world;
}

async function openDelveForFixture(
  tx: Tx,
  input: PlaceInput,
): Promise<{ progress: ProgressState; world: ServerWorld } | null> {
  const { expeditionId, heroId, index, progress, now } = input;
  const surface = await surfaceWorld(tx, loadInputOf(input), SURFACE_OF_DELVES);
  const levels = await loadWorlds(tx, loadInputOf(input), Object.values(index.delves).flat());
  const entered = enterDelveFixture({
    progress,
    surface,
    now,
    holdsLevel: (mapId) => levels.has(mapId),
  });
  if (!entered) return null;
  const { record, fresh } = entered;
  const world = fresh
    ? createDelveWorld(record, heroId, await heroSightOf(tx, heroId), gameBoardsOf(tx))
    : levels.get(currentLevelOf(record).mapId)!;
  standIn(entered.progress, world);
  await saveWorlds(tx, expeditionId, [surface, world], []);
  await writeWorldIndex(tx, expeditionId, withDelvesOf(index, entered.progress.delves));
  return { progress: entered.progress, world };
}

async function loadWorlds(
  tx: Tx,
  input: LoadInput,
  mapIds: readonly string[],
): Promise<Map<string, ServerWorld>> {
  const worlds = new Map<string, ServerWorld>();
  for (const mapId of mapIds) {
    const held = await loadWorld(tx, input, mapId);
    if (held) worlds.set(mapId, held);
  }
  return worlds;
}

async function worldFinders(
  tx: Tx,
  input: LoadInput & Pick<PlaceInput, 'index'>,
  current: ServerWorld,
): Promise<WorldFinders> {
  const { expeditionId, heroId, index } = input;
  const others = mapIdsIn(index).filter((mapId) => mapId !== current.mapId);
  const worlds = await loadWorlds(tx, input, others);
  const seed = await expeditionSeed(tx, expeditionId);
  const sight = await heroSightOf(tx, heroId);
  const game = gameBoardsOf(tx);
  return {
    game,
    loadStored: (key) =>
      (isSurfaceLocation(key) ? worlds.get(index.surface[key] ?? '') : null) ?? null,
    loadById: (mapId) => worlds.get(mapId) ?? null,
    create: (key) =>
      openBoard(catalogueBoardSource(key, randomUUID(), seed), { heroId, sight, game }),
  };
}

const noFinders = (game: GameBoards): WorldFinders => ({
  game,
  loadStored: () => null,
  loadById: () => null,
  create: () => {
    throw new Error('This command never builds a map');
  },
});

export function clientWorld(world: ServerWorld, mover: WorldMover) {
  return clientWorldSnapshotSchema.parse(
    projectWorldSnapshot(serializeWorld(world), boardView(), reachOnHeldWorld(world, mover)),
  );
}

async function buildWorldResponse(
  tx: Tx,
  input: Omit<LoadInput, 'presence'>,
  draft: WorldResponseDraft,
): Promise<WorldResponse> {
  const { current, destinationMapId, ...response } = draft;
  if (!current) return parseWorldResponse(worldResponseSchema, response);
  const { presence } = current.progress;
  const world =
    current.world ?? (presence && (await loadWorld(tx, { ...input, presence }, presence.mapId)));
  if (!world) throw new PlayerCommandError('NO_WORLD');
  const travel =
    destinationMapId && response.replayed
      ? { locationKey: world.locationKey, world: clientWorld(world, current) }
      : response.travel;
  const hero =
    response.replayed && response.result === 'applied'
      ? publicHeroPlaceOf(world)
      : (response.hero ?? publicHeroPlaceOf(world));
  return parseWorldResponse(
    worldResponseSchema,
    projectWorldResponse({
      ...response,
      ...(travel ? { travel } : {}),
      hero,
      reach: travel?.world.reach ?? reachOnHeldWorld(world, current),
    }),
  );
}

@Injectable()
export class WorldService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(HeroesService) private readonly heroes: HeroesService,
  ) {}

  battleRules: BattleRules = BATTLE_RULES;

  async execute(userId: string, raw: unknown): Promise<WorldResponse> {
    if (JSON.stringify(raw ?? null).length > MAX_COMMAND_BYTES) {
      throw new PlayerCommandError('PAYLOAD_TOO_LARGE');
    }
    const envelope = PlayerCommandEnvelopeSchema.safeParse(raw);
    if (!envelope.success) throw new PlayerCommandError('INVALID_ENVELOPE');
    const { commandId, heroId, expectedRevision, command: sent } = envelope.data;
    if (!isWorldCommandType(sent.type)) throw new PlayerCommandError('UNKNOWN_COMMAND');
    if (sent.type === 'DEV_RESET_DELVES' && !e2eFixturesEnabled())
      throw new PlayerCommandError('FORBIDDEN');
    const hero = await this.heroes.findOwned(heroId, userId);
    if (!hero) throw new PlayerCommandError('FORBIDDEN');
    const parsed = WORLD_COMMAND_SCHEMAS[sent.type].safeParse(sent);
    if (!parsed.success) throw new PlayerCommandError('INVALID_COMMAND');
    const command = parsed.data;
    if (command.payload.heroId !== heroId) throw new PlayerCommandError('FORBIDDEN');

    const expeditionId = await ensureExpedition(this.db, userId, heroId);
    return this.db.transaction(async (tx) => {
      const game = gameBoardsOf(tx);
      const before = new Map<string, ReturnType<typeof visibleTokenSpots>>();
      const source = new Map<string, ReturnType<typeof worldEventSource>['visibility']>();
      let battleVisible = false;
      const prepare = (world: ServerWorld) => {
        game.tokenEvents.drain();
        const { visibility, spots } = worldEventSource(world);
        source.set(world.mapId, visibility);
        before.set(world.mapId, spots);
        if (world.engagement) {
          const visibleIds = new Set(spots.values());
          battleVisible = world.engagement.squadIds.every((id) => visibleIds.has(id));
        }
        if (world.battle && battleVisible) {
          const id = world.battle.boardId;
          const map = game.boardOf(id);
          if (map) {
            source.set(id, 'UNFOGGED');
            before.set(id, visibleTokenSpots(map, 'UNFOGGED'));
          }
        }
        return spots;
      };
      const response = await this.run(
        tx,
        { userId, heroId, commandId, expectedRevision, command, expeditionId },
        prepare,
      );
      const events = game.tokenEvents.drain();
      let tokenEvents: ClientTokenEvent[] | undefined;
      if (events.length && response.result === 'applied' && source.size) {
        const battle = response.steps?.at(-1)?.battle;
        if (battle && battleVisible) source.set(battleBoardMapId(battle.id), 'UNFOGGED');
        const after = new Map<string, ReturnType<typeof visibleTokenSpots>>();
        for (const [id, visibility] of source) {
          const map = game.boardOf(id);
          if (map) after.set(id, visibleTokenSpots(map, visibility));
        }
        tokenEvents = projectTokenEvents(events, before, after);
      }
      return buildWorldResponse(
        tx,
        { expeditionId, heroId, now: Date.now() },
        tokenEvents?.length ? { ...response, tokenEvents } : response,
      );
    });
  }

  private async run(
    tx: Tx,
    input: {
      userId: string;
      heroId: string;
      commandId: string;
      expectedRevision: number;
      command: WorldPlayerCommand;
      expeditionId: string;
    },
    prepareTokenEvents: (world: ServerWorld) => ReturnType<typeof visibleTokenSpots>,
  ): Promise<WorldResponseDraft> {
    const { userId, heroId, commandId, expectedRevision, command, expeditionId } = input;
    await lockExpedition(tx, expeditionId);
    await createInitialAggregates(tx, heroId);
    const loaded = await loadAggregatesForUpdate(tx, heroId, AGGREGATE_KINDS);
    const { inventory, progress } = loaded;
    if (!inventory || !progress) throw new Error(`Hero ${heroId} is missing an aggregate`);
    const current = { progress: progress.state, inventory: inventory.state };

    const [prior] = await tx
      .select()
      .from(commandJournal)
      .where(eq(commandJournal.commandId, commandId))
      .limit(1);
    if (prior) {
      if (
        prior.heroId !== heroId ||
        prior.userId !== userId ||
        prior.aggregateKind !== 'progress' ||
        prior.commandType !== command.type
      ) {
        throw new PlayerCommandError('FORBIDDEN');
      }
      const events = readJournalEvents(prior.events);
      const projection = events.find(({ type }) => type === SQUAD_EVENT_PROJECTION);
      const receipt = events.find(({ type }) => type === WORLD_MOVEMENT_RECEIPT);
      const response = {
        commandId,
        result: prior.result,
        ...(prior.reason ? { code: prior.reason } : {}),
        replayed: true,
        events: projectSquadEvents(
          events.filter(
            ({ type }) => type !== SQUAD_EVENT_PROJECTION && type !== WORLD_MOVEMENT_RECEIPT,
          ),
          (projection?.payload as SquadEventProjection | undefined) ?? { visibleSquadIds: [] },
        ),
        revealed: [],
        effects: [],
        hero: null,
        aggregates: {
          inventory: projectAggregate(inventory),
          progress: projectAggregate(progress),
        },
      };
      const movement = receipt && worldReceiptSchema.parse(receipt.payload);
      const loaded =
        prior.result === 'applied' ||
        !!movement?.hero ||
        (prior.result === 'rejected' && !earlyRefusalCodeSchema.safeParse(prior.reason).success);
      return { ...response, ...movement, ...(loaded ? { current } : {}) };
    }

    const projection: SquadEventProjection = { visibleSquadIds: [] };
    const journal = (
      result: 'applied' | 'rejected' | 'conflict',
      events: DomainEvent[],
      reason: string | null,
      newRevision: number | null,
      receipt?: z.infer<typeof worldReceiptSchema>,
    ) => {
      const projected = projectSquadEvents(events, projection);
      const journalEvents =
        projected.length === events.length &&
        projected.every((event, index) => event === events[index])
          ? events
          : [...events, { type: SQUAD_EVENT_PROJECTION, payload: projection }];
      return tx.insert(commandJournal).values({
        commandId,
        userId,
        heroId,
        aggregateKind: 'progress',
        commandType: command.type,
        payload: command.payload,
        expectedRevision,
        result,
        reason,
        events: receipt
          ? [...journalEvents, { type: WORLD_MOVEMENT_RECEIPT, payload: receipt }]
          : journalEvents,
        newRevision,
      });
    };
    const respond = (
      result: WorldResponse['result'],
      code: string | undefined,
      events: DomainEvent[],
      world: ServerWorld | null,
      effects: WorldEffect[] = [],
    ): z.infer<typeof baseWorldResponseSchema> & Pick<WorldResponseDraft, 'current'> => ({
      commandId,
      result,
      ...(code ? { code } : {}),
      events: projectSquadEvents(events, projection),
      revealed: [],
      effects,
      hero: world ? publicHeroPlaceOf(world) : null,
      ...(world ? { current: { ...current, world } } : {}),
      aggregates: {
        inventory: projectAggregate(inventory),
        progress: projectAggregate(progress),
      },
    });

    if (progress.revision !== expectedRevision) {
      await journal('conflict', [], 'REVISION_CONFLICT', null);
      return respond('conflict', 'REVISION_CONFLICT', [], null);
    }

    const index = await readWorldIndex(tx, expeditionId);
    const now = Date.now();

    let world: ServerWorld | null;
    const progressState = structuredClone(progress.state);
    const heldQuest = await readServerDocument(tx, expeditionId, 'srv-quest');
    if (heldQuest !== null && !parseQuestRunDoc(heldQuest).suspended) {
      await journal('rejected', [], 'QUEST_OPEN', null);
      return respond('rejected', 'QUEST_OPEN', [], null);
    }
    if (command.type === 'WORLD_ENTER') {
      const { locationKey } = command.payload;
      const refused = enterRefusal(progressState.presence, locationKey);
      if (refused) {
        await journal('rejected', [], refused, null);
        return respond('rejected', refused, [], null);
      }
      world = await placeHeroIn(
        tx,
        { expeditionId, heroId, index, progress: progressState, now },
        locationKey,
      );
      if (!world) {
        await journal('rejected', [], 'NO_WORLD', null);
        return respond('rejected', 'NO_WORLD', [], null);
      }
      const { progress: next, events } = trackGameDay(
        progress.state,
        {
          progress: progressState,
          events: [{ type: 'WORLD_ENTERED', payload: { heroId, locationKey, mapId: world.mapId } }],
        },
        now,
      );
      const saved = await saveAggregate(tx, heroId, 'progress', progress.revision, next);
      await journal('applied', events, null, saved);
      return {
        ...respond('applied', undefined, events, world),
        current: { ...current, world, progress: next },
        aggregates: {
          inventory: projectAggregate(inventory),
          progress: projectAggregate({ ...progress, revision: saved, state: next }),
        },
      };
    }

    const presence = progressState.presence;
    const mismatch = mapRefusal(presence, command);
    if (mismatch) {
      await journal('rejected', [], mismatch, null);
      return respond('rejected', mismatch, [], null);
    }
    world = presence
      ? await loadWorld(tx, { expeditionId, heroId, now, presence }, presence.mapId)
      : null;
    if (!world || !presence) {
      await journal('rejected', [], 'NO_WORLD', null);
      return respond('rejected', 'NO_WORLD', [], null);
    }

    const run: WorldRun = {
      world,
      progress: progressState,
      inventory: inventory.state,
      heroId,
      now,
      client:
        command.type === 'WORLD_ACTION' || command.type === 'WORLD_TICK'
          ? (command.payload.client as WorldClientHint | undefined)
          : undefined,
    };
    const needsFinders =
      command.type === 'DEV_RESET_DELVES' ||
      command.type === 'WORLD_TRAVEL' ||
      command.type === 'WORLD_PORTAL_ENTER' ||
      command.type === 'WORLD_PORTAL_FLEE' ||
      command.type === 'WORLD_PORTAL_CLOSE' ||
      (command.type === 'WORLD_BATTLE' && command.payload.kind === 'close');
    const finders = needsFinders
      ? await worldFinders(tx, { expeditionId, heroId, index, now, presence }, world)
      : noFinders(gameBoardsOf(tx));
    const spots = prepareTokenEvents(world);
    projection.visibleSquadIds = [...spots.values()];
    if (world.battle) projection.battleId = world.battle.id;
    const previouslyHidden = hiddenCellsOf(world.map);
    const movement = movementOf(run, command);
    const walked = movement.kind === 'walk' ? movement : undefined;
    let crossed: ReturnType<typeof travelWorld> | undefined;
    if (walked?.walk.stopReason === 'MAP_CONNECTOR') {
      const crossingFinders = await worldFinders(
        tx,
        { expeditionId, heroId, index, now, presence },
        world,
      );
      const crossing: TravelRun = {
        ...run,
        ...crossingFinders,
        world: walked.world,
        progress: walked.progress,
        inventory: walked.inventory,
      };
      crossed = trackWorldProgress(walked.progress, travelWorld(crossing, { kind: 'exit' }), now);
    }
    if (
      command.type === 'DEV_RESET_DELVES' ||
      command.type === 'WORLD_TRAVEL' ||
      command.type === 'WORLD_PORTAL_ENTER' ||
      command.type === 'WORLD_PORTAL_FLEE' ||
      crossed?.ok
    ) {
      const travelRun: TravelRun & PortalRun = { ...run, ...finders };
      const travelled =
        crossed?.ok && walked
          ? {
              ...crossed,
              events: [...walked.events, ...crossed.events],
              effects: [...walked.effects, ...crossed.effects],
            }
          : command.type === 'DEV_RESET_DELVES'
            ? resetDelvesWorld(travelRun)
            : trackWorldProgress(
                progress.state,
                command.type === 'WORLD_TRAVEL'
                  ? travelWorld(
                      { ...travelRun, delveAccess: readDevDelveAccess() },
                      command.payload.via,
                    )
                  : command.type === 'WORLD_PORTAL_FLEE'
                    ? fleePortalWorld(travelRun, command.payload)
                    : enterPortalWorld(travelRun),
                now,
              );
      if (!travelled.ok) {
        const response = respond(
          'rejected',
          travelled.code,
          travelled.events,
          world,
          travelled.effects,
        );
        await journal('rejected', travelled.events, travelled.code, null, {
          hero: response.hero,
          revealed: response.revealed,
        });
        return response;
      }
      const { departed, destination, removed, touched } = travelled;
      installQuestEntrances(destination, travelled.progress);
      await saveWorlds(tx, expeditionId, [...touched, departed, destination], removed);
      await this.indexWorlds(tx, expeditionId, index, travelled.progress, destination);
      const savedProgress = await saveAggregate(
        tx,
        heroId,
        'progress',
        progress.revision,
        travelled.progress,
      );
      const travelAggregates: ProjectedAggregates = {
        progress: projectAggregate({
          ...progress,
          revision: savedProgress,
          state: travelled.progress,
        }),
      };
      if (JSON.stringify(travelled.inventory) !== JSON.stringify(inventory.state)) {
        const revision = await saveAggregate(
          tx,
          heroId,
          'inventory',
          inventory.revision,
          travelled.inventory,
        );
        travelAggregates.inventory = projectAggregate({
          ...inventory,
          revision,
          state: travelled.inventory,
        });
        const entries = ledgerEntriesFor(travelled.events, inventory.state);
        if (entries.length > 0) {
          await tx
            .insert(itemLedger)
            .values(entries.map((entry) => ({ heroId, commandId, ...entry })));
        }
      }
      const travel = {
        locationKey: destination.locationKey,
        world: clientWorld(destination, travelled),
      };
      const walk = walked?.walk;
      const receipt =
        walk || command.type === 'WORLD_TRAVEL'
          ? {
              walk,
              hero: publicHeroPlaceOf(destination),
              destinationMapId: destination.mapId,
              revealed: [],
            }
          : undefined;
      await journal('applied', travelled.events, null, savedProgress, receipt);
      const response = {
        ...respond('applied', undefined, travelled.events, destination, travelled.effects),
        touched: [departed, ...touched]
          .filter((other) => !removed.includes(other.mapId))
          .filter((other) => other.locationKey !== destination.locationKey)
          .map((other) => ({
            locationKey: other.locationKey,
            world: clientWorld(other, travelled),
          })),
        travel,
        current: { ...travelled, world: destination },
        aggregates: { inventory: projectAggregate(inventory), ...travelAggregates },
      };
      return walk ? { ...response, walk } : response;
    }
    if (command.type === 'WORLD_BATTLE') {
      const fought = trackWorldProgress(
        progress.state,
        battleWorld({ ...run, ...finders }, command.payload, this.battleRules),
        now,
      );
      if (!fought.ok) {
        const response = respond('rejected', fought.code, fought.events, world);
        await journal('rejected', fought.events, fought.code, null, {
          hero: response.hero,
          revealed: response.revealed,
        });
        return response;
      }
      const committed = await this.commitBattle(tx, {
        expeditionId,
        heroId,
        commandId,
        index,
        progress,
        inventory,
        fought,
      });
      await journal('applied', fought.events, null, committed.progressRevision);
      return {
        commandId,
        ...committed.response,
        current: { ...fought, world: fought.respawn?.destination ?? fought.world },
        revealed: fought.respawn
          ? []
          : revealedCellsOf(fought.world, previouslyHidden, boardView()),
        events: projectSquadEvents(fought.events, projection),
        steps: fought.steps.map((step) => ({
          ...step,
          events: projectSquadEvents(step.events, projection),
        })),
      };
    }
    const outcome = worldOutcomeOf(run, command, finders, movement, progress.state);
    const aggregates: ProjectedAggregates = {};
    if (
      outcome.inventory &&
      outcome.inventory !== inventory.state &&
      JSON.stringify(outcome.inventory) !== JSON.stringify(inventory.state)
    ) {
      const revision = await saveAggregate(
        tx,
        heroId,
        'inventory',
        inventory.revision,
        outcome.inventory,
      );
      aggregates.inventory = projectAggregate({
        ...inventory,
        revision,
        state: outcome.inventory,
      });
      const entries = ledgerEntriesFor(outcome.events, inventory.state);
      if (entries.length > 0) {
        await tx
          .insert(itemLedger)
          .values(entries.map((entry) => ({ heroId, commandId, ...entry })));
      }
    }
    if (!outcome.ok) {
      const response = respond('rejected', outcome.code, outcome.events, world, outcome.effects);
      const walk =
        movement.kind === 'firstStepRefusal'
          ? {
              steps: [],
              stopReason: 'STEP_REFUSED' as const,
              code: movement.code,
              at: movement.at,
            }
          : undefined;
      const receipt = {
        ...(walk ? { walk } : {}),
        hero: response.hero,
        revealed: response.revealed,
      };
      await journal('rejected', outcome.events, outcome.code, null, receipt);
      const rejected = {
        ...response,
        current: { ...current, world, inventory: outcome.inventory ?? inventory.state },
        aggregates: { ...response.aggregates, ...aggregates },
      };
      return { ...rejected, ...receipt };
    }

    const saved = await saveAggregate(tx, heroId, 'progress', progress.revision, outcome.progress);
    aggregates.progress = projectAggregate({
      ...progress,
      revision: saved,
      state: outcome.progress,
    });
    await saveWorld(tx, expeditionId, outcome.world);
    for (const other of outcome.touched ?? []) await saveWorld(tx, expeditionId, other);
    const battleId = battleIdForWorld(outcome.world, outcome.events);
    if (battleId) projection.battleId = battleId;
    const hero = publicHeroPlaceOf(outcome.world);
    const revealed = revealedCellsOf(outcome.world, previouslyHidden, boardView());
    const walk =
      crossed?.ok === false && walked
        ? { steps: walked.walk.steps, stopReason: 'TRAVEL_REFUSED' as const, code: crossed.code }
        : walked?.walk;
    const receipt = walk ? { walk, hero, revealed } : undefined;
    await journal('applied', outcome.events, null, saved, receipt);
    const response = {
      commandId,
      result: 'applied' as const,
      events: projectSquadEvents(outcome.events, projection),
      revealed,
      effects: outcome.effects,
      touched: (outcome.touched ?? []).map((other) => ({
        locationKey: other.locationKey,
        world: clientWorld(other, outcome),
      })),
      engagement: projectEngagementForClient(outcome.world.engagement),
      hero,
      current: outcome,
      aggregates: { inventory: projectAggregate(inventory), ...aggregates },
    };
    return receipt ? { ...response, ...receipt } : response;
  }

  private async indexWorlds(
    tx: Tx,
    expeditionId: string,
    index: WorldIndex,
    progress: ProgressState,
    { locationKey, mapId }: ServerWorld,
  ): Promise<void> {
    if (isSurfaceLocation(locationKey)) index.surface[locationKey] = mapId;
    await writeWorldIndex(tx, expeditionId, withDelvesOf(index, progress.delves));
  }

  private async commitBattle(
    tx: Tx,
    input: {
      expeditionId: string;
      heroId: string;
      commandId: string | null;
      index: WorldIndex;
      progress: LoadedAggregate<'progress'>;
      inventory: LoadedAggregate<'inventory'>;
      fought: Extract<BattleWorldOutcome, { ok: true }>;
    },
  ): Promise<{
    progressRevision: number;
    response: Omit<z.infer<typeof baseWorldResponseSchema>, 'commandId' | 'revealed'> & {
      steps: BattleStep[];
    };
  }> {
    const { expeditionId, heroId, commandId, index, progress, inventory, fought } = input;
    const progressRevision = await saveAggregate(
      tx,
      heroId,
      'progress',
      progress.revision,
      fought.progress,
    );
    const aggregates: ProjectedAggregates = {
      progress: projectAggregate({
        ...progress,
        revision: progressRevision,
        state: fought.progress,
      }),
    };
    const inventoryChanged = JSON.stringify(fought.inventory) !== JSON.stringify(inventory.state);
    if (inventoryChanged) {
      const revision = await saveAggregate(
        tx,
        heroId,
        'inventory',
        inventory.revision,
        fought.inventory,
      );
      aggregates.inventory = projectAggregate({
        ...inventory,
        revision,
        state: fought.inventory,
      });
      const entries = ledgerEntriesFor(fought.events, inventory.state);
      if (commandId && entries.length > 0) {
        await tx
          .insert(itemLedger)
          .values(entries.map((entry) => ({ heroId, commandId, ...entry })));
      }
    } else {
      aggregates.inventory = projectAggregate(inventory);
    }

    const { respawn } = fought;
    let current = fought.world;
    const touched: ServerWorld[] = [];
    if (respawn) {
      const { departed, destination, removed } = respawn;
      await saveWorlds(tx, expeditionId, [...respawn.touched, departed, destination], removed);
      await this.indexWorlds(tx, expeditionId, index, fought.progress, destination);
      touched.push(
        ...[departed, ...respawn.touched].filter((other) => !removed.includes(other.mapId)),
      );
      current = respawn.destination;
    } else {
      await saveWorld(tx, expeditionId, fought.world);
    }
    return {
      progressRevision,
      response: {
        result: 'applied',
        ...(fought.rejected ? { code: fought.rejected } : {}),
        events: fought.events,
        effects: [],
        steps: fought.steps,
        serverNowMs: fought.serverNowMs,
        engagement: projectEngagementForClient(fought.world.engagement),
        touched: touched.map((other) => ({
          locationKey: other.locationKey,
          world: clientWorld(other, fought),
        })),
        ...(respawn
          ? {
              travel: {
                locationKey: respawn.destination.locationKey,
                world: clientWorld(respawn.destination, fought),
              },
            }
          : {}),
        hero: publicHeroPlaceOf(current),
        aggregates,
      },
    };
  }

  async ensure(userId: string, heroId: string, locationKey: LocationKey): Promise<unknown> {
    const hero = await this.heroes.findOwned(heroId, userId);
    if (!hero) throw new PlayerCommandError('FORBIDDEN');
    const expeditionId = await ensureExpedition(this.db, userId, heroId);
    return this.db.transaction(async (tx) => {
      await lockExpedition(tx, expeditionId);
      await createInitialAggregates(tx, heroId);
      const aggregates = await loadAggregates(tx, heroId, ['progress', 'inventory']);
      const progress = aggregates.progress!.state;
      const mover = { progress, inventory: aggregates.inventory!.state };
      const index = await readWorldIndex(tx, expeditionId);
      const input = { expeditionId, heroId, index, progress, now: Date.now() };
      if (!isSurfaceLocation(locationKey)) {
        const level = await heldLevel(tx, input);
        return level ? clientWorld(level, mover) : null;
      }
      const known = index.surface[locationKey];
      const world = await surfaceWorld(tx, loadInputOf(input), locationKey);
      const changed = installQuestEntrances(world, progress);
      if (changed || world.mapId !== known) await saveWorld(tx, expeditionId, world);
      if (world.mapId !== known) await writeWorldIndex(tx, expeditionId, index);
      return clientWorld(world, mover);
    });
  }

  async settleDefeat(userId: string, heroId: string): Promise<void> {
    const hero = await this.heroes.findOwned(heroId, userId);
    if (!hero) throw new PlayerCommandError('FORBIDDEN');
    const expeditionId = await ensureExpedition(this.db, userId, heroId);
    await this.db.transaction(async (tx) => {
      await lockExpedition(tx, expeditionId);
      await createInitialAggregates(tx, heroId);
      const { progress, inventory } = await loadAggregatesForUpdate(tx, heroId, AGGREGATE_KINDS);
      const mapId = progress?.state.presence?.mapId;
      if (!progress || !inventory || !mapId) return;
      const now = Date.now();
      const index = await readWorldIndex(tx, expeditionId);
      const place = { expeditionId, heroId, index, now, presence: progress.state.presence };
      const world = await loadWorld(tx, place, mapId);
      if (!world && isDelveLocation(progress.state.presence?.locationKey)) {
        const homeBoard = homeOf(journeyOf(progress.state)).board;
        const camp = await surfaceWorld(tx, place, homeBoard);
        const home = leaveLostLevel(progress.state, camp, inventory.state);
        await saveWorlds(tx, expeditionId, [camp], home.removed);
        await this.indexWorlds(tx, expeditionId, index, home.progress, camp);
        await saveAggregate(tx, heroId, 'progress', progress.revision, home.progress);
        if (home.inventory !== inventory.state) {
          await saveAggregate(tx, heroId, 'inventory', inventory.revision, home.inventory);
        }
        return;
      }
      if (world?.battle?.phase !== 'ended' || world.battle.outcome !== 'defeat') return;
      const finders = await worldFinders(tx, place, world);
      const fought = battleWorld(
        {
          world,
          progress: structuredClone(progress.state),
          inventory: structuredClone(inventory.state),
          heroId,
          now,
          ...finders,
        },
        { kind: 'close', heroId },
        this.battleRules,
      );
      if (!fought.ok) return;
      await this.commitBattle(tx, {
        expeditionId,
        heroId,
        commandId: null,
        index,
        progress,
        inventory,
        fought,
      });
    });
  }

  async snapshot(userId: string, heroId: string): Promise<unknown> {
    const hero = await this.heroes.findOwned(heroId, userId);
    if (!hero) throw new PlayerCommandError('FORBIDDEN');
    const expeditionId = await ensureExpedition(this.db, userId, heroId);
    return this.db.transaction(async (tx) => {
      await lockExpedition(tx, expeditionId);
      await createInitialAggregates(tx, heroId);
      const loaded = await loadAggregatesForUpdate(tx, heroId, AGGREGATE_KINDS);
      const { progress, inventory } = loaded;
      const mapId = progress?.state.presence?.mapId;
      if (!progress || !inventory || !mapId) return null;
      const now = Date.now();
      let world = await loadWorldDocument(tx, {
        expeditionId,
        heroId,
        mapId,
        now,
        presence: progress.state.presence,
        delves: progress.state.delves,
      });
      if (!world) return null;
      let mover = { progress: progress.state, inventory: inventory.state };
      if (world.battle) {
        const settled = battleWorld(
          {
            world,
            progress: structuredClone(progress.state),
            inventory: structuredClone(inventory.state),
            heroId,
            now,
            ...noFinders(gameBoardsOf(tx)),
          },
          { kind: 'sync', heroId },
          this.battleRules,
        );
        if (settled.ok) {
          await this.commitBattle(tx, {
            expeditionId,
            heroId,
            commandId: null,
            index: await readWorldIndex(tx, expeditionId),
            progress,
            inventory,
            fought: settled,
          });
          world = settled.world;
          mover = settled;
        }
      }
      return {
        ...clientWorld(world, mover),
        battleView: serverBattleView(world),
        serverNowMs: now,
      };
    });
  }

  async battleFixture(userId: string, heroId: string, raw: unknown): Promise<unknown> {
    if (!e2eFixturesEnabled()) throw new PlayerCommandError('FORBIDDEN');
    const fixture = battleFixtureSchema.safeParse(raw);
    if (!fixture.success) throw new PlayerCommandError('INVALID_COMMAND');
    const hero = await this.heroes.findOwned(heroId, userId);
    if (!hero) throw new PlayerCommandError('FORBIDDEN');
    const expeditionId = await ensureExpedition(this.db, userId, heroId);
    return this.db.transaction(async (tx) => {
      await lockExpedition(tx, expeditionId);
      const { progress } = await loadAggregatesForUpdate(tx, heroId, ['progress']);
      const mapId = progress?.state.presence?.mapId;
      const now = Date.now();
      const presence = progress?.state.presence ?? null;
      const world = mapId
        ? await loadWorld(tx, { expeditionId, heroId, now, presence }, mapId)
        : null;
      if (!world?.battle) throw new PlayerCommandError('INVALID_COMMAND');
      world.battle = applyBattleFixture(world.battle, fixture.data, now);
      world.battle.turnClockMs = now;
      await saveWorld(tx, expeditionId, world);
      return {
        battleView: serverBattleView(world),
        serverNowMs: now,
        taskCorrectOption: world.battle.task?.options.indexOf(world.battle.task.answer) ?? null,
      };
    });
  }

  async worldFixture(userId: string, heroId: string, raw: unknown): Promise<unknown> {
    if (!e2eFixturesEnabled()) throw new PlayerCommandError('FORBIDDEN');
    const fixture = worldFixtureSchema.safeParse(raw);
    if (!fixture.success) throw new PlayerCommandError('INVALID_COMMAND');
    const hero = await this.heroes.findOwned(heroId, userId);
    if (!hero) throw new PlayerCommandError('FORBIDDEN');
    const expeditionId = await ensureExpedition(this.db, userId, heroId);
    return this.db.transaction(async (tx) => {
      await lockExpedition(tx, expeditionId);
      const { progress } = await loadAggregatesForUpdate(tx, heroId, ['progress']);
      if (!progress) throw new PlayerCommandError('INVALID_COMMAND');
      const mapId = progress.state.presence?.mapId;
      const presence = progress.state.presence ?? null;
      const place = { expeditionId, heroId, now: Date.now(), presence };
      const world = mapId ? await loadWorld(tx, place, mapId) : null;
      if (!world || world.battle) throw new PlayerCommandError('INVALID_COMMAND');
      const previouslyHidden = hiddenCellsOf(world.map);
      const placed = applyWorldFixture(world, fixture.data);
      if (!placed) throw new PlayerCommandError('INVALID_COMMAND');
      await saveWorld(tx, expeditionId, world);
      const moved = presenceOn(world);
      const response = {
        ...placed,
        revealed: revealedCellsOf(world, previouslyHidden, boardView()),
      };
      if (isDeepStrictEqual(moved, presence))
        return parseWorldResponse(worldFixtureResponseSchema, response);
      const state = { ...progress.state, presence: moved };
      const revision = await saveAggregate(tx, heroId, 'progress', progress.revision, state);
      return parseWorldResponse(worldFixtureResponseSchema, {
        ...response,
        aggregates: { progress: projectAggregate({ ...progress, revision, state }) },
      });
    });
  }

  async delveSeedFixture(userId: string, heroId: string, raw: unknown): Promise<unknown> {
    if (!e2eFixturesEnabled()) throw new PlayerCommandError('FORBIDDEN');
    const fixture = delveSeedFixtureSchema.safeParse(raw);
    if (!fixture.success) throw new PlayerCommandError('INVALID_COMMAND');
    const hero = await this.heroes.findOwned(heroId, userId);
    if (!hero) throw new PlayerCommandError('FORBIDDEN');
    const expeditionId = await ensureExpedition(this.db, userId, heroId);
    return this.db.transaction(async (tx) => {
      await lockExpedition(tx, expeditionId);
      const { progress } = await loadAggregatesForUpdate(tx, heroId, ['progress']);
      const state = progress ? pinDelveSeed(progress.state, fixture.data.seed) : null;
      if (!progress || !state) throw new PlayerCommandError('INVALID_COMMAND');
      const revision = await saveAggregate(tx, heroId, 'progress', progress.revision, state);
      return { aggregates: { progress: projectAggregate({ ...progress, revision, state }) } };
    });
  }

  async relocateFixture(userId: string, heroId: string, raw: unknown): Promise<unknown> {
    if (!e2eFixturesEnabled()) throw new PlayerCommandError('FORBIDDEN');
    const fixture = relocateFixtureSchema.safeParse(raw);
    if (!fixture.success) throw new PlayerCommandError('INVALID_COMMAND');
    const hero = await this.heroes.findOwned(heroId, userId);
    if (!hero) throw new PlayerCommandError('FORBIDDEN');
    const expeditionId = await ensureExpedition(this.db, userId, heroId);
    return this.db.transaction(async (tx) => {
      await lockExpedition(tx, expeditionId);
      await createInitialAggregates(tx, heroId);
      const { progress } = await loadAggregatesForUpdate(tx, heroId, ['progress']);
      if (!progress) throw new Error(`Hero ${heroId} has no progress aggregate`);
      const input = {
        expeditionId,
        heroId,
        index: await readWorldIndex(tx, expeditionId),
        progress: structuredClone(progress.state),
        now: Date.now(),
      };
      const { locationKey } = fixture.data;
      const surface = isSurfaceLocation(locationKey)
        ? await placeHeroIn(tx, input, locationKey)
        : null;
      const placed = surface
        ? { progress: input.progress, world: surface }
        : await openDelveForFixture(tx, input);
      if (!placed) throw new PlayerCommandError('INVALID_COMMAND');
      const { progress: state, world } = placed;
      const revision = await saveAggregate(tx, heroId, 'progress', progress.revision, state);
      return {
        hero: publicHeroPlaceOf(world),
        aggregates: { progress: projectAggregate({ ...progress, revision, state }) },
      };
    });
  }
}
