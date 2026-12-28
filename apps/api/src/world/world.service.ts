import { worldsWithTokenChanges } from '@hexoflat/engine/world/world-finders';
import { EHexActionType } from '@hexoflat/engine/enums/hex-action-type';
import { cellOptions } from '@hexoflat/engine/hero-portal/options';
import { endpointOn } from '@hexoflat/engine/hero-portal/state';
import { expireHeroPortal, openHeroPortal } from '@hexoflat/engine/hero-portal/interaction';
import { readJournalEvents } from '../db/journal-events';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { Inject, Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { assertNever } from '@hexoflat/engine/utils/assert-never';
import { refusedStepWalkSchema, worldReachSchema } from '@hexoflat/engine/world/server-world';
import { walkWorld, type WalkContext } from '@hexoflat/engine/world/world-walk';
import {
  AGGREGATE_KINDS,
  WORLD_COMMAND_SCHEMAS,
  actWorld,
  answerEffortStep,
  installQuestEntrances,
  clientWorldSnapshotSchema,
  cellCoordinatesSchema,
  catalogueBoardSource,
  openBoard,
  isWorldCommandType,
  revealedCellsOf,
  revealedCellsResponseSchema,
  projectEngagementForClient,
  projectWorldSnapshot,
  requestEffortStep,
  worldWalkSchema,
  type ClientWorldSnapshot,
  type DomainEvent,
  type Presence,
  type ProgressState,
  type ServerWorld,
  type WorldClientHint,
  type TravelRun,
  type WorldEffect,
  type WorldOutcome,
  type WorldPlayerCommand,
  type WorldRun,
  enterRefusal,
  relocateFixtureSchema,
  travelWorld,
  type TravelOutcome,
  createDelveWorld,
  currentLevelOf,
  enterDelveFixture,
  type WorldFinders,
} from '@hexoflat/engine';
import { interact } from '@hexoflat/engine/token-interaction/interact';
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
import {
  applyWorldFixture,
  delveSeedFixtureSchema,
  pinDelveSeed,
  worldFixtureSchema,
} from '@hexoflat/engine/world/world-fixtures';
import { homeOf, journeyOf } from '@hexoflat/engine/world/journey';
import { releaseLostDelve } from '@hexoflat/engine/delves/release-lost-delve';
import { mapRefusal } from '@hexoflat/engine/world/map-guard';
import {
  projectSquadEvents,
  projectTokenEvents,
  visibleTokenSpots,
  type ClientTokenEvent,
  type SquadEventProjection,
} from '@hexoflat/engine/world/client-token-events';
import { revealedTokensOf } from '@hexoflat/engine/world/client-projection';
import type { DelveAccessConfig } from '@hexoflat/engine/delves/delve-access';
import { presenceOn, requireArrival } from '@hexoflat/engine/world/board-arrival';
import { heroCellOf, moveHero } from '@hexoflat/engine/world/hero-presence';
import { withTokensLaidOut } from '@hexoflat/engine/world/token-layout';
import { boardView, e2eFixturesEnabled } from '../common/e2e-fixtures';
import { DB, type Db } from '../db/db.module';
import { commandJournal, itemLedger } from '../db/schema';
import { ensureExpedition, expeditionSeed, lockExpedition } from '../expedition/expedition-store';
import { HeroesService } from '../heroes/heroes.service';
import { explorerOf, type GameBoards } from '@hexoflat/engine/world/game-boards';
import {
  deleteWorldDocuments,
  drawnTokenChoiceFor,
  expeditionGame,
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

import { reachOnHeldWorld, trackWorldProgress, worldEventSource } from './world-command-outcome';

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
  revealedTokens: clientWorldSnapshotSchema.shape.tokens.optional(),
  cellOptions: clientWorldSnapshotSchema.shape.cellOptions,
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
});

const earlyRefusalCodeSchema = z.enum(['MAP_MISMATCH', 'HERO_ELSEWHERE', 'NO_WORLD']);
const noWorldResponseSchema = worldOutcomeResponseSchema.extend({
  hero: z.null(),
  reach: z.never().optional(),
  walk: z.never().optional(),
  revealedTokens: z.never().optional(),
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

const worldFixtureResponseSchema = z.strictObject({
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

type CrossingCommand = Extract<WorldPlayerCommand, { type: 'WORLD_TRAVEL' | 'WORLD_INTERACT' }>;

function isCrossingCommand(command: WorldPlayerCommand): command is CrossingCommand {
  return (
    command.type === 'WORLD_TRAVEL' ||
    (command.type === 'WORLD_INTERACT' && command.payload.action === EHexActionType.ENTER)
  );
}

function everyDelveBlockedOn(locationKey: LocationKey): DelveAccessConfig {
  return { [locationKey]: { blocked: true, blockedEntrances: [] } };
}

function crossingOutcome(run: TravelRun, command: CrossingCommand): TravelOutcome {
  switch (command.type) {
    case 'WORLD_TRAVEL':
      return travelWorld(
        { ...run, delveAccess: everyDelveBlockedOn(run.world.locationKey) },
        command.payload.via,
      );
    case 'WORLD_INTERACT':
      if (command.payload.action !== EHexActionType.ENTER) throw new Error('INVALID_CROSSING');
      return interact(run, command.payload);
    default:
      return assertNever(command);
  }
}

function worldActionOutcome(run: WorldRun, command: WorldPlayerCommand) {
  switch (command.type) {
    case 'REQUEST_EFFORT_STEP':
      return requestEffortStep(run, command.payload.target);
    case 'WORLD_ACTION': {
      const { heroId, coordinates, actionType, toolKey } = command.payload;
      return actWorld(run, { heroId, coordinates, actionType, toolKey, now: run.now });
    }
    default:
      throw new Error(`Command ${command.type} does not run as a world action`);
  }
}

async function actionFinders(
  tx: Tx,
  input: LoadInput & Pick<PlaceInput, 'index'>,
  run: WorldRun,
  command: WorldPlayerCommand,
): Promise<WorldFinders> {
  const empty = noFinders(gameBoardsOf(tx));
  const pair = run.progress.returnPair;
  const mapId =
    command.type === 'WORLD_EXPIRE_PORTAL' && pair
      ? pair.camp.mapId === run.world.map.id
        ? pair.origin.mapId
        : pair.camp.mapId
      : command.type === 'WORLD_INTERACT' && command.payload.action === 'USE'
        ? input.index.surface[homeOf(journeyOf(run.progress)).board]
        : undefined;
  if (!mapId || mapId === run.world.map.id) return empty;
  const remote = await loadWorld(tx, input, mapId);
  return {
    ...empty,
    loadStored: (key) => (key === remote?.locationKey ? remote : null),
    loadById: (id) => (id === mapId ? remote : null),
  };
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
      if (command.type === 'WORLD_EXPIRE_PORTAL')
        return expireHeroPortal({ ...run, ...finders }, command.payload.originId);
      if (command.type === 'WORLD_INTERACT' && command.payload.action === 'USE')
        return trackWorldProgress(
          before,
          openHeroPortal({ ...run, ...finders }, command.payload),
          run.now,
        );
      return trackWorldProgress(before, worldActionOutcome(run, command), run.now);
    default:
      return assertNever(movement);
  }
}

interface LoadInput {
  expeditionId: string;
  heroId: string;
  presence: Presence | null;
}

async function loadWorld(tx: Tx, input: LoadInput, mapId: string) {
  const { expeditionId, heroId, presence } = input;
  return loadWorldDocument(tx, { expeditionId, heroId, mapId, presence });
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
    if (!removed.includes(world.map.id)) await saveWorld(tx, expeditionId, world);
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
  return withTokensLaidOut(
    openBoard(catalogueBoardSource(locationKey, mapId, await expeditionSeed(tx, expeditionId)), {
      heroId,
      sight: await heroSightOf(tx, heroId),
      game: await expeditionGame(tx, expeditionId),
    }),
    await drawnTokenChoiceFor(tx, heroId),
  );
}

async function heldLevel(tx: Tx, input: PlaceInput): Promise<ServerWorld | null> {
  const { expeditionId, heroId, progress } = input;
  const { presence } = progress;
  if (!isDelveLocation(presence?.locationKey)) return null;
  return loadWorld(tx, { expeditionId, heroId, presence }, presence.mapId);
}

const loadInputOf = (input: PlaceInput): LoadInput & Pick<PlaceInput, 'index'> => ({
  expeditionId: input.expeditionId,
  heroId: input.heroId,
  index: input.index,
  presence: input.progress.presence,
});

async function boardLeftFor(
  tx: Tx,
  input: LoadInput,
  destination: ServerWorld,
): Promise<ServerWorld | null> {
  const { presence } = input;
  if (!presence || presence.mapId === destination.map.id) return null;
  const left = await loadWorld(tx, input, presence.mapId);
  if (left) left.returnHex = heroCellOf(left);
  return left;
}

async function bringHeroTo(tx: Tx, input: PlaceInput, world: ServerWorld): Promise<void> {
  const { expeditionId, heroId, progress } = input;
  const left = await boardLeftFor(tx, loadInputOf(input), world);
  if (!heroCellOf(world)) {
    const arrival = requireArrival(world.returnHex, 'PRESENCE', world);
    moveHero(world, { id: heroId, sight: await heroSightOf(tx, heroId) }, arrival);
  }
  if (left) await saveWorld(tx, expeditionId, left);
  progress.presence = presenceOn(world);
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
  await bringHeroTo(tx, input, world);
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
  await saveWorld(tx, expeditionId, surface);
  await bringHeroTo(tx, { ...input, progress: entered.progress }, world);
  await saveWorld(tx, expeditionId, world);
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
  const others = mapIdsIn(index).filter((mapId) => mapId !== current.map.id);
  const worlds = await loadWorlds(tx, input, others);
  const seed = await expeditionSeed(tx, expeditionId);
  const sight = await heroSightOf(tx, heroId);
  const choice = await drawnTokenChoiceFor(tx, heroId);
  const game = gameBoardsOf(tx);
  return {
    game,
    loadStored: (key) =>
      (isSurfaceLocation(key) ? worlds.get(index.surface[key] ?? '') : null) ?? null,
    loadById: (mapId) => worlds.get(mapId) ?? null,
    create: (key) =>
      withTokensLaidOut(
        openBoard(catalogueBoardSource(key, randomUUID(), seed), { heroId, sight, game }),
        choice,
      ),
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
  const pair = mover.progress.returnPair;
  return clientWorldSnapshotSchema.parse({
    ...projectWorldSnapshot(
      world,
      boardView(),
      reachOnHeldWorld(world, mover),
      mover.inventory.equip,
      mover.progress,
    ),
    ...(pair &&
      endpointOn(pair, world.map.id) && {
        portalExpiry: {
          originId: pair.origin.tokenId,
          remainingMs: Math.max(0, pair.expiresAt - Date.now()),
        },
      }),
  });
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
      ? presenceOn(world)
      : (response.hero ?? presenceOn(world));
  return parseWorldResponse(
    worldResponseSchema,
    projectWorldResponse({
      ...response,
      ...(current.progress.teleport && !travel
        ? { cellOptions: cellOptions(world, current.progress, current.inventory.equip) }
        : {}),
      ...(travel ? { travel } : {}),
      hero,
      reach: travel?.world.reach ?? reachOnHeldWorld(world, current),
    }),
  );
}

@Injectable()
export class WorldService implements OnModuleDestroy {
  private readonly portalTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly logger = new Logger(WorldService.name);

  onModuleDestroy() {
    for (const timer of this.portalTimers.values()) clearTimeout(timer);
    this.portalTimers.clear();
  }

  private scheduleExpiry(
    userId: string,
    heroId: string,
    expiry: ClientWorldSnapshot['portalExpiry'],
  ) {
    const previous = this.portalTimers.get(heroId);
    if (previous) clearTimeout(previous);
    this.portalTimers.delete(heroId);
    if (!expiry) return;
    const timer = setTimeout(() => {
      this.portalTimers.delete(heroId);
      void this.expireDuePortal(userId, heroId, expiry.originId).catch((error: unknown) =>
        this.logger.error(error),
      );
    }, expiry.remainingMs);
    timer.unref();
    this.portalTimers.set(heroId, timer);
  }

  private async expireDuePortal(userId: string, heroId: string, originId: string) {
    const { progress } = await loadAggregates(this.db, heroId, ['progress']);
    const pair = progress?.state.returnPair;
    const expectedMapId = progress?.state.presence?.mapId;
    if (!progress || !expectedMapId || !pair || pair.origin.tokenId !== originId) return;
    const remainingMs = pair.expiresAt - Date.now();
    if (remainingMs > 0) return this.scheduleExpiry(userId, heroId, { originId, remainingMs });
    const result = await this.execute(userId, {
      commandId: randomUUID(),
      heroId,
      aggregate: 'progress',
      expectedRevision: progress.revision,
      command: { type: 'WORLD_EXPIRE_PORTAL', payload: { heroId, expectedMapId, originId } },
    });
    if (result.result === 'conflict' && !this.portalTimers.has(heroId))
      this.scheduleExpiry(userId, heroId, { originId, remainingMs: 100 });
  }

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(HeroesService) private readonly heroes: HeroesService,
  ) {}

  async execute(userId: string, raw: unknown): Promise<WorldResponse> {
    if (JSON.stringify(raw ?? null).length > MAX_COMMAND_BYTES) {
      throw new PlayerCommandError('PAYLOAD_TOO_LARGE');
    }
    const envelope = PlayerCommandEnvelopeSchema.safeParse(raw);
    if (!envelope.success) throw new PlayerCommandError('INVALID_ENVELOPE');
    const { commandId, heroId, expectedRevision, command: sent } = envelope.data;
    if (!isWorldCommandType(sent.type)) throw new PlayerCommandError('UNKNOWN_COMMAND');
    const hero = await this.heroes.findOwned(heroId, userId);
    if (!hero) throw new PlayerCommandError('FORBIDDEN');
    const parsed = WORLD_COMMAND_SCHEMAS[sent.type].safeParse(sent);
    if (!parsed.success) throw new PlayerCommandError('INVALID_COMMAND');
    const command = parsed.data;
    if (command.payload.heroId !== heroId) throw new PlayerCommandError('FORBIDDEN');

    const expeditionId = await ensureExpedition(this.db, userId, heroId);
    const result = await this.db.transaction(async (tx) => {
      const game = gameBoardsOf(tx);
      const before = new Map<string, ReturnType<typeof visibleTokenSpots>>();
      const source = new Map<string, ReturnType<typeof worldEventSource>['visibility']>();
      const prepare = (world: ServerWorld) => {
        game.tokenEvents.drain();
        const { visibility, spots } = worldEventSource(world);
        source.set(world.map.id, visibility);
        before.set(world.map.id, spots);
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
        const after = new Map<string, ReturnType<typeof visibleTokenSpots>>();
        for (const [id, visibility] of source) {
          const map = game.boardOf(id);
          if (map) after.set(id, visibleTokenSpots(map, visibility));
        }
        tokenEvents = projectTokenEvents(events, before, after);
      }
      return buildWorldResponse(
        tx,
        { expeditionId, heroId },
        tokenEvents?.length ? { ...response, tokenEvents } : response,
      );
    });
    if (result.result === 'applied') {
      const expiry = result.travel?.world.portalExpiry ?? result.touched?.[0]?.world.portalExpiry;
      if (expiry || result.events.some(({ type }) => type === 'HERO_PORTALS_REMOVED'))
        this.scheduleExpiry(userId, heroId, expiry);
    }
    return result;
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
      hero: world ? presenceOn(world) : null,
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
          events: [
            { type: 'WORLD_ENTERED', payload: { heroId, locationKey, mapId: world.map.id } },
          ],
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
      ? await loadWorld(tx, { expeditionId, heroId, presence }, presence.mapId)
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
        command.type === 'WORLD_ACTION'
          ? (command.payload.client as WorldClientHint | undefined)
          : undefined,
    };
    const loadInput = { expeditionId, heroId, index, presence };
    let finders = isCrossingCommand(command)
      ? await worldFinders(tx, loadInput, world)
      : await actionFinders(tx, loadInput, run, command);
    const spots = prepareTokenEvents(world);
    projection.visibleSquadIds = [...spots.values()];
    const { revealCount } = explorerOf(world.map);
    const movement = movementOf(run, command);
    const walked = movement.kind === 'walk' ? movement : undefined;
    let crossed: TravelOutcome | undefined;
    if (walked?.walk.stopReason === 'MAP_CONNECTOR') {
      finders = await worldFinders(tx, loadInput, world);
      const crossing: TravelRun = {
        ...run,
        ...finders,
        world: walked.world,
        progress: walked.progress,
        inventory: walked.inventory,
      };
      crossed = trackWorldProgress(walked.progress, travelWorld(crossing, { kind: 'exit' }), now);
    }
    const travelled =
      crossed?.ok && walked
        ? {
            ...crossed,
            events: [...walked.events, ...crossed.events],
            effects: [...walked.effects, ...crossed.effects],
          }
        : isCrossingCommand(command)
          ? trackWorldProgress(
              progress.state,
              crossingOutcome({ ...run, ...finders }, command),
              now,
            )
          : undefined;
    if (travelled) {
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
      const { departed, destination, removed } = travelled;
      const boards = worldsWithTokenChanges(finders, departed, destination);
      installQuestEntrances(destination, travelled.progress);
      await saveWorlds(tx, expeditionId, boards, removed);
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
        walk || isCrossingCommand(command)
          ? {
              walk,
              hero: presenceOn(destination),
              destinationMapId: destination.map.id,
              revealed: [],
            }
          : undefined;
      await journal('applied', travelled.events, null, savedProgress, receipt);
      const response = {
        ...respond('applied', undefined, travelled.events, destination, travelled.effects),
        touched: boards
          .filter((other) => !removed.includes(other.map.id))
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
    const outcome = worldOutcomeOf(run, command, finders, movement, progress.state);
    const aggregates: ProjectedAggregates = {};
    if (
      outcome.ok &&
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
        current: { ...current, world, inventory: inventory.state },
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
    const boards = worldsWithTokenChanges(finders, outcome.world);
    await saveWorlds(tx, expeditionId, boards, []);
    const hero = presenceOn(outcome.world);
    const explored = explorerOf(outcome.world.map).cellsSince(revealCount);
    const revealed = revealedCellsOf(outcome.world, explored, boardView());
    const revealedTokens = revealedTokensOf(
      outcome.world,
      explored,
      boardView(),
      outcome.inventory.equip,
      outcome.progress,
    );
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
      revealedTokens,
      effects: outcome.effects,
      engagement: projectEngagementForClient(outcome.world.engagement),
      hero,
      current: outcome,
      ...(boards.length > 1 || command.type === 'WORLD_EXPIRE_PORTAL'
        ? {
            touched: boards.map((other) => ({
              locationKey: other.locationKey,
              world: clientWorld(other, outcome),
            })),
          }
        : {}),
      aggregates: { inventory: projectAggregate(inventory), ...aggregates },
    };
    return receipt ? { ...response, ...receipt } : response;
  }

  private async indexWorlds(
    tx: Tx,
    expeditionId: string,
    index: WorldIndex,
    progress: ProgressState,
    { locationKey, map }: ServerWorld,
  ): Promise<void> {
    if (isSurfaceLocation(locationKey)) index.surface[locationKey] = map.id;
    await writeWorldIndex(tx, expeditionId, withDelvesOf(index, progress.delves));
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
      if (changed || world.map.id !== known) await saveWorld(tx, expeditionId, world);
      if (world.map.id !== known) await writeWorldIndex(tx, expeditionId, index);
      const snapshot = clientWorld(world, mover);
      if (snapshot.portalExpiry && !this.portalTimers.has(heroId))
        this.scheduleExpiry(userId, heroId, snapshot.portalExpiry);
      return snapshot;
    });
  }

  async recoverLostBoard(userId: string, heroId: string): Promise<void> {
    const hero = await this.heroes.findOwned(heroId, userId);
    if (!hero) throw new PlayerCommandError('FORBIDDEN');
    const expeditionId = await ensureExpedition(this.db, userId, heroId);
    await this.db.transaction(async (tx) => {
      await lockExpedition(tx, expeditionId);
      const { progress, inventory } = await loadAggregatesForUpdate(tx, heroId, [
        'progress',
        'inventory',
      ]);
      const presence = progress?.state.presence ?? null;
      if (!progress || !inventory || !isDelveLocation(presence?.locationKey)) return;
      const index = await readWorldIndex(tx, expeditionId);
      if (await loadWorld(tx, { expeditionId, heroId, presence }, presence.mapId)) return;
      const home = homeOf(journeyOf(progress.state)).board;
      const released = releaseLostDelve(progress.state, inventory.state, presence.mapId);
      const input = {
        expeditionId,
        heroId,
        index: withDelvesOf(index, released.progress.delves),
        progress: released.progress,
        now: Date.now(),
      };
      await placeHeroIn(tx, input, home);
      await saveWorlds(tx, expeditionId, [], released.removed);
      await saveAggregate(tx, heroId, 'progress', progress.revision, input.progress);
      if (released.inventory !== inventory.state)
        await saveAggregate(tx, heroId, 'inventory', inventory.revision, released.inventory);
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
      const { presence } = progress.state;
      const world = await loadWorld(tx, { expeditionId, heroId, presence }, mapId);
      if (!world) return null;
      const snapshot = clientWorld(world, { progress: progress.state, inventory: inventory.state });
      if (snapshot.portalExpiry && !this.portalTimers.has(heroId))
        this.scheduleExpiry(userId, heroId, snapshot.portalExpiry);
      return { ...snapshot, serverNowMs: now };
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
      const { progress } = await loadAggregates(tx, heroId, ['progress']);
      const presence = progress?.state.presence;
      const world =
        presence && (await loadWorld(tx, { expeditionId, heroId, presence }, presence.mapId));
      const found = world && applyWorldFixture(world, fixture.data);
      if (!found) throw new PlayerCommandError('INVALID_COMMAND');
      return parseWorldResponse(worldFixtureResponseSchema, found);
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
        hero: presenceOn(world),
        aggregates: { progress: projectAggregate({ ...progress, revision, state }) },
      };
    });
  }
}
