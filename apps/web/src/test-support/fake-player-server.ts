import { revealedCellsOf } from '@hexoflat/engine/world/client-projection';
import { hiddenCellsOf } from '@hexoflat/engine/world/hero-sight-reveal';
import {
  AGGREGATES,
  playerCommandAggregate,
  PLAYER_COMMAND_REVISION,
  PLAYER_COMMAND_SCHEMAS,
  executePlayerCommand,
  isPlayerCommandType,
  serverInventoryContext,
  serverQuestContext,
  serverTradeContext,
  type PlayerAggregates,
} from '@hexoflat/engine';
import {
  actWorld,
  answerEffortStep,
  battleWorld,
  closePortalWorld,
  enterPortalWorld,
  openPortalWorld,
  requestEffortStep,
  travelWorld,
  tickWorld,
  type ServerWorld,
  type WorldClientHint,
} from '@hexoflat/engine';
import {
  clientEngagement,
  clientWorld,
  fakeKnowledgeStep,
  fixtureReach,
  freshFakeWorld,
} from './fake-world-builders';
import { enterRefusal } from '@hexoflat/engine/world/enter-rule';
import { mapRefusal } from '@hexoflat/engine/world/map-guard';
import { presenceOn } from '@hexoflat/engine/world/board-arrival';
import {
  liftHero,
  standTestHeroBack,
  teleportHero,
} from '@hexoflat/engine/world/hero-presence-test-setup';
import { testGame } from '@hexoflat/engine/world/game-boards-test-setup';
import type { TravelArrival } from '@hexoflat/engine/world/travel-types';
import { walkWorld } from '@hexoflat/engine/world/world-walk';
import { canEnter, HERO_ARRIVAL } from '@hexoflat/engine/boards/board-queries';
import { boardCellsWithTokens } from '@hexoflat/engine/world/token-commands';
import { getHexNeighbors } from '@hexoflat/engine/utils/hex-utils';
import {
  createFakePlayerSocketModule,
  fakeWorldBase,
  fakeWorldRefusal,
} from './fake-player-transport';
import { PLAIN_WALK } from '@hexoflat/engine/world/world-walk-test-setup';
import type {
  HeroSnapshot,
  PlayerCommandResponse,
  PlayerEnvelope,
} from '@/services/player/player-socket';

interface Store {
  heroId: string;
  inventory: { revision: number; state: PlayerAggregates['inventory'] };
  progress: { revision: number; state: PlayerAggregates['progress'] };
}

export const FAKE_RNG_SEED = 'fake-player-server-rng-seed';

let store: Store | null = null;
let world: ServerWorld | null = null;
const storedWorlds = new Map<string, ServerWorld>();
const moverOf = ({ inventory, progress }: Store): PlayerAggregates => ({
  inventory: inventory.state,
  progress: progress.state,
});
export const sentCommands: PlayerEnvelope[] = [];

export function resetFakePlayerServer(
  heroId: string,
  tweak?: (progress: PlayerAggregates['progress']) => void,
): void {
  const progress = AGGREGATES.progress.createInitial({ heroId });
  tweak?.(progress);
  store = {
    heroId,
    inventory: { revision: 0, state: AGGREGATES.inventory.createInitial({ heroId }) },
    progress: { revision: 0, state: progress },
  };
  sentCommands.length = 0;
  world = null;
  storedWorlds.clear();
}

function projectProgress(progress: Store['progress']) {
  return {
    revision: progress.revision,
    state: AGGREGATES.progress.project(progress.state, { rngSeed: FAKE_RNG_SEED }, Date.now()),
  };
}

export function snapshot(): HeroSnapshot {
  const s = store!;
  return {
    heroId: s.heroId,
    aggregates: {
      inventory: { revision: s.inventory.revision, state: s.inventory.state },
      progress: projectProgress(s.progress),
    },
  };
}

function handle(envelope: PlayerEnvelope) {
  sentCommands.push(envelope);
  const s = store!;
  const respond = (
    result: PlayerCommandResponse['result'],
    code?: string,
    events: PlayerCommandResponse['events'] = [],
  ) => ({
    commandId: envelope.commandId,
    result,
    ...(code ? { code } : {}),
    events,
    aggregates: snapshot().aggregates,
  });
  const { type } = envelope.command;
  if (!isPlayerCommandType(type)) return respond('rejected', 'UNKNOWN_COMMAND');
  const parsed = PLAYER_COMMAND_SCHEMAS[type].safeParse(envelope.command);
  if (!parsed.success) return respond('rejected', 'INVALID_COMMAND');
  const command = parsed.data;
  const primary = playerCommandAggregate(command.type);
  if (s[primary].revision !== envelope.expectedRevision)
    return respond('conflict', 'REVISION_CONFLICT');
  if (
    PLAYER_COMMAND_REVISION[command.type] === 'aggregate' &&
    (command.payload as { revision: number }).revision !== envelope.expectedRevision
  ) {
    return respond('rejected', 'INVALID_COMMAND');
  }
  s.inventory.state.revision = s.inventory.revision;
  if (command.type === 'KNOWLEDGE' && command.payload.action.kind === 'step') {
    if (!world) return respond('rejected', 'INVALID_STEP');
    const { outcome, revealed } = fakeKnowledgeStep(world, moverOf(s), command);
    if (!outcome.ok) return respond('rejected', outcome.code, outcome.events);
    saveFakeWorld(outcome.world, outcome);
    const reach = fakeReach(outcome.world);
    return { ...respond('applied', undefined, outcome.events), revealed, reach };
  }
  const outcome = executePlayerCommand(moverOf(s), command, {
    devGrantAllowed: true,
    inventory: serverInventoryContext(s.progress.state.presence),
    rngSeed: FAKE_RNG_SEED,
    trade: { ...serverTradeContext(s.progress.state.presence, FAKE_RNG_SEED), dayId: 1 },
    quest: serverQuestContext(s.progress.state.presence),
  });
  if (!outcome.ok) return respond('rejected', outcome.code, outcome.events);
  const changed: HeroSnapshot['aggregates'] = {};
  if (outcome.changed.inventory) {
    s.inventory = { revision: s.inventory.revision + 1, state: outcome.changed.inventory };
    changed.inventory = { revision: s.inventory.revision, state: s.inventory.state };
  }
  if (outcome.changed.progress) {
    s.progress = { revision: s.progress.revision + 1, state: outcome.changed.progress };
    changed.progress = projectProgress(s.progress);
  }
  return {
    commandId: envelope.commandId,
    result: 'applied' as const,
    events: outcome.events,
    aggregates: changed,
    ...((type === 'MOVE_ITEM' || type === 'AUTO_PLACE_ITEM' || type === 'DEV_SET_INVENTORY') &&
    world
      ? { revealed: [], reach: fakeReach(world) }
      : {}),
  };
}

export const fakePlayerSocketModule = () =>
  createFakePlayerSocketModule(snapshot, handle, handleWorld);

export function fakeProgressRow(): Store['progress'] {
  return store!.progress;
}

const freshWorld = (location: string) => freshFakeWorld(location, store!);

export const fakeInventoryRow = (): Store['inventory'] => store!.inventory;

export function fakeStoredWorld(mapId: string): ServerWorld | null {
  return storedWorlds.get(mapId) ?? null;
}

export function fakeStoredWorldOf(locationKey: string): ServerWorld | null {
  return [...storedWorlds.values()].find((stored) => stored.locationKey === locationKey) ?? null;
}

export function fakeConnector(location: string, side: 'N' | 'S') {
  const { map } = fakeStoredWorldOf(location)!;
  const exit = map.tiles.find((tile) => tile.exit === side)!;
  const board = boardCellsWithTokens(map);
  const from = getHexNeighbors(exit.coordinates)
    .map((at) => map.tileAt(at))
    .find((tile) => !tile?.exit && canEnter(tile, HERO_ARRIVAL, board))!.coordinates;
  return { target: exit.coordinates, from };
}

export function fakePresence() {
  return store!.progress.state.presence;
}

export function fakePlaceHero(at: { columnIndex: number; rowIndex: number }): void {
  teleportHero(world!, at);
  const { presence } = store!.progress.state;
  if (presence) presence.coordinates = { ...at };
}

export function fakeStoreWorld(held: ServerWorld): void {
  for (const [mapId, stored] of storedWorlds) {
    if (stored.locationKey === held.locationKey) storedWorlds.delete(mapId);
  }
  storedWorlds.set(held.mapId, held);
}

export function fakeRelocate(locationKey: string): void {
  const held = fakeStoredWorldOf(locationKey)!;
  const row = store!.progress;
  standTestHeroBack(held);
  row.state.presence = presenceOn(held);
  row.revision += 1;
  world = held;
}

export function fakeEnsureWorld(locationKey: string) {
  const held = fakeStoredWorldOf(locationKey) ?? freshWorld(locationKey);
  storedWorlds.set(held.mapId, held);
  return fakeClientWorld(held);
}

const fakeReach = (held: ServerWorld) => fixtureReach(held, moverOf(store!));

export const fakeClientWorld = (held: ServerWorld) => clientWorld(held, fakeReach(held));

const refuseFakeWorld = (commandId: string, code: string) =>
  fakeWorldRefusal(commandId, code, snapshot().aggregates);

function enterFake(commandId: string, locationKey: string) {
  const s = store!;
  const refused = enterRefusal(s.progress.state.presence, locationKey);
  if (refused) return refuseFakeWorld(commandId, refused);
  fakeEnsureWorld(locationKey);
  const entered = fakeStoredWorldOf(locationKey)!;
  standTestHeroBack(entered);
  const presence = presenceOn(entered);
  const progress = { ...structuredClone(s.progress.state), presence };
  saveFakeWorld(entered, { progress, inventory: s.inventory.state });
  return {
    ...fakeWorldBase(commandId),
    result: 'applied' as const,
    hero: presence,
    reach: fakeReach(entered),
    aggregates: snapshot().aggregates,
  };
}

function handleWorld(envelope: PlayerEnvelope) {
  sentCommands.push(envelope);
  const { command, commandId, expectedRevision } = envelope;
  const s = store!;
  if (s.progress.revision !== expectedRevision)
    return refuseFakeWorld(commandId, 'REVISION_CONFLICT');
  if (command.type === 'WORLD_ENTER')
    return enterFake(commandId, (command.payload as { locationKey: string }).locationKey);
  const refused = mapRefusal(s.progress.state.presence, command);
  if (refused) return refuseFakeWorld(commandId, refused);
  if (!world) return refuseFakeWorld(commandId, 'NO_WORLD');
  const base = fakeWorldBase(commandId);
  const payload = command.payload as Parameters<typeof actWorld>[1] &
    Parameters<typeof answerEffortStep>[1] & {
      target: Parameters<typeof walkWorld>[1];
      client?: WorldClientHint;
      via: Parameters<typeof travelWorld>[1];
    };
  const run = {
    ...moverOf(s),
    world,
    heroId: s.heroId,
    now: Date.now(),
    client: payload.client,
  };
  const { type } = command;
  const finders = fakeFinders(run.world);
  const travelRun = { ...run, ...finders };
  if (type === 'WORLD_BATTLE') return battleFake(envelope, base, travelRun);
  const travel =
    type === 'WORLD_TRAVEL'
      ? travelWorld(travelRun, payload.via)
      : type === 'WORLD_PORTAL_ENTER'
        ? enterPortalWorld(travelRun)
        : undefined;
  if (travel) return travelFake(base, run.world, travel);
  const previouslyHidden = hiddenCellsOf(run.world.map);
  const movement =
    type === 'WORLD_MOVE_TO'
      ? walkWorld(run, payload.target, PLAIN_WALK)
      : type === 'ANSWER_EFFORT_STEP'
        ? answerEffortStep(run, payload, PLAIN_WALK)
        : undefined;
  const outcome =
    movement ??
    (type === 'REQUEST_EFFORT_STEP'
      ? requestEffortStep(run, payload.target)
      : type === 'WORLD_ACTION'
        ? actWorld(run, {
            heroId: s.heroId,
            coordinates: payload.coordinates,
            actionType: payload.actionType,
            toolKey: payload.toolKey,
            now: run.now,
          })
        : type === 'WORLD_PORTAL_OPEN'
          ? openPortalWorld(run, payload.target)
          : type === 'WORLD_PORTAL_CLOSE'
            ? closePortalWorld(travelRun)
            : tickWorld(run));
  if (!outcome.ok) {
    const { code, events, effects } = outcome;
    const at = movement?.kind === 'firstStepRefusal' ? movement.at : undefined;
    const response = { ...refuseFakeWorld(commandId, code), events, effects };
    return {
      ...response,
      ...(at && { at }),
      hero: presenceOn(run.world),
      reach: fakeReach(run.world),
    };
  }
  let walk = movement?.kind === 'walk' ? movement.walk : undefined;
  if (walk?.stopReason === 'MAP_CONNECTOR') {
    const crossed = travelWorld({ ...travelRun, ...outcome }, { kind: 'exit' });
    if (crossed.ok) {
      const response = travelFake(base, run.world, crossed);
      return {
        ...response,
        events: [...outcome.events, ...crossed.events],
        effects: [...outcome.effects, ...crossed.effects],
        walk,
      };
    }
    walk = { steps: walk.steps, stopReason: 'TRAVEL_REFUSED', code: crossed.code };
  }
  saveFakeWorld(outcome.world, outcome);
  return {
    ...base,
    walk,
    reach: fakeReach(outcome.world),
    events: outcome.events,
    effects: outcome.effects,
    result: 'applied' as const,
    touched: (outcome.touched ?? []).map(fixtureWorldDocument),
    revealed: revealedCellsOf(outcome.world, previouslyHidden, 'PLAYER'),
    engagement: clientEngagement(outcome.world),
    hero: presenceOn(outcome.world),
    aggregates: snapshot().aggregates,
  };
}

function fakeFinders(current: ServerWorld) {
  const away = (held: ServerWorld | undefined | null) => {
    if (!held || held === current) return null;
    if (current.battle) liftHero(held, store!.heroId);
    return held;
  };
  return {
    loadStored: (location: string) =>
      away([...storedWorlds.values()].find((w) => w.locationKey === location && w !== current)),
    loadById: (mapId: string) => away(storedWorlds.get(mapId)),
    create: (key: string) => away(freshWorld(key))!,
    game: testGame(),
  };
}

const fixtureWorldDocument = (held: ServerWorld) => ({
  locationKey: held.locationKey,
  world: fakeClientWorld(held),
});

type FakeWorldState = Pick<TravelArrival, 'progress' | 'inventory'> & { touched?: ServerWorld[] };

function saveFakeWorld(next: ServerWorld, { progress, inventory, touched = [] }: FakeWorldState) {
  const s = store!;
  world = next;
  for (const held of [next, ...touched]) storedWorlds.set(held.mapId, held);
  s.progress = { revision: s.progress.revision + 1, state: progress };
  if (inventory !== s.inventory.state) {
    s.inventory = { revision: s.inventory.revision + 1, state: inventory };
  }
}

function saveFakeTravel(travel: TravelArrival) {
  const { departed, destination, removed, touched } = travel;
  for (const [mapId, held] of storedWorlds) {
    if (held.locationKey === departed.locationKey) storedWorlds.delete(mapId);
  }
  if (!removed.includes(departed.mapId)) storedWorlds.set(departed.mapId, departed);
  saveFakeWorld(destination, travel);
  return {
    travel: fixtureWorldDocument(destination),
    touched: [departed, ...touched]
      .filter((other) => !removed.includes(other.mapId))
      .map(fixtureWorldDocument),
  };
}

function travelFake(
  base: ReturnType<typeof fakeWorldBase>,
  origin: ServerWorld,
  outcome: ReturnType<typeof travelWorld>,
) {
  const travel = outcome.ok ? saveFakeTravel(outcome) : undefined;
  return {
    ...base,
    events: outcome.events,
    effects: outcome.effects,
    result: outcome.ok ? ('applied' as const) : ('rejected' as const),
    ...(!outcome.ok && { code: outcome.code }),
    hero: presenceOn(outcome.ok ? outcome.destination : origin),
    reach: travel?.travel.world.reach ?? fakeReach(origin),
    ...travel,
    aggregates: snapshot().aggregates,
  };
}

function battleFake(
  envelope: PlayerEnvelope,
  base: { commandId: string; revealed: never[]; effects: never[]; events: never[] },
  run: Parameters<typeof tickWorld>[0] & ReturnType<typeof fakeFinders>,
) {
  const s = store!;
  const payload = envelope.command.payload as Parameters<typeof battleWorld>[1];
  const previouslyHidden = hiddenCellsOf(run.world.map);
  const outcome = battleWorld(run, payload);
  if (!outcome.ok) {
    return {
      ...base,
      events: outcome.events,
      result: 'rejected' as const,
      code: outcome.code,
      hero: presenceOn(run.world),
      reach: fakeReach(run.world),
      aggregates: snapshot().aggregates,
    };
  }
  let nextWorld = outcome.world;
  const respawn = outcome.respawn;
  let travel: { locationKey: string; world: unknown } | undefined;
  let touched: { locationKey: string; world: unknown }[] = [];
  if (respawn) {
    const { departed, destination, removed } = respawn;
    for (const [mapId, held] of storedWorlds) {
      if (held.locationKey === departed.locationKey) storedWorlds.delete(mapId);
    }
    if (!removed.includes(departed.mapId)) storedWorlds.set(departed.mapId, departed);
    storedWorlds.set(destination.mapId, destination);
    for (const other of respawn.touched) storedWorlds.set(other.mapId, other);
    nextWorld = destination;
    travel = {
      locationKey: destination.locationKey,
      world: clientWorld(destination, fixtureReach(destination, respawn)),
    };
    touched = [departed, ...respawn.touched]
      .filter((other) => !removed.includes(other.mapId))
      .map((other) => ({
        locationKey: other.locationKey,
        world: clientWorld(other),
      }));
  } else {
    storedWorlds.set(outcome.world.mapId, outcome.world);
  }
  world = nextWorld;
  s.progress = { revision: s.progress.revision + 1, state: respawn?.progress ?? outcome.progress };
  const inventory = respawn?.inventory ?? outcome.inventory;
  if (inventory !== s.inventory.state) {
    s.inventory = { revision: s.inventory.revision + 1, state: inventory };
  }
  return {
    ...base,
    events: outcome.events,
    revealed: respawn ? [] : revealedCellsOf(outcome.world, previouslyHidden, 'PLAYER'),
    steps: outcome.steps,
    serverNowMs: outcome.serverNowMs,
    engagement: clientEngagement(outcome.world),
    ...(outcome.rejected ? { code: outcome.rejected } : {}),
    ...(travel ? { travel, touched } : {}),
    result: 'applied' as const,
    hero: presenceOn(nextWorld),
    reach: fakeReach(nextWorld),
    aggregates: snapshot().aggregates,
  };
}

export const fakeCurrentWorld = (): ServerWorld | null => world;

export const fakeHeroId = (): string => store!.heroId;
