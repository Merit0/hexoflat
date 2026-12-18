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
import { clientEngagement, clientWorld, freshFakeWorld } from './fake-world-builders';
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

function handle(envelope: PlayerEnvelope): PlayerCommandResponse {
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
  const type = envelope.command.type;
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
  const outcome = executePlayerCommand(
    { inventory: s.inventory.state, progress: s.progress.state },
    command,
    {
      devGrantAllowed: true,
      inventory: serverInventoryContext(s.progress.state.presence),
      rngSeed: FAKE_RNG_SEED,
      trade: { ...serverTradeContext(s.progress.state.presence, FAKE_RNG_SEED), dayId: 1 },
      quest: serverQuestContext(s.progress.state.presence),
    },
  );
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
    result: 'applied',
    events: outcome.events,
    aggregates: changed,
  };
}

export function fakePlayerSocketModule() {
  class PlayerSocketError extends Error {
    constructor(readonly code: string) {
      super(code);
    }
  }
  class PlayerSocket {
    connected = true;
    onTakenOver() {}
    connect() {
      return Promise.resolve();
    }
    subscribe() {
      return Promise.resolve(snapshot());
    }
    send(envelope: PlayerEnvelope) {
      return Promise.resolve(handle(envelope));
    }
    sendWorld(envelope: PlayerEnvelope) {
      return Promise.resolve(handleWorld(envelope));
    }
    close() {}
  }
  return { PlayerSocket, PlayerSocketError };
}

export function fakeProgressRow(): Store['progress'] {
  return store!.progress;
}

const freshWorld = (location: string) => freshFakeWorld(location, store!);

export function fakeInventoryRow(): Store['inventory'] {
  return store!.inventory;
}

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
  return clientWorld(held);
}

function enterFake(envelope: PlayerEnvelope) {
  sentCommands.push(envelope);
  const s = store!;
  const locationKey = (envelope.command.payload as { locationKey: string }).locationKey;
  const base = { commandId: envelope.commandId, revealed: [], effects: [], events: [] };
  if (s.progress.revision !== envelope.expectedRevision) {
    return {
      ...base,
      result: 'conflict' as const,
      code: 'REVISION_CONFLICT',
      hero: null,
      aggregates: snapshot().aggregates,
    };
  }
  const refused = enterRefusal(s.progress.state.presence, locationKey);
  if (refused) {
    return {
      ...base,
      result: 'rejected' as const,
      code: refused,
      hero: null,
      aggregates: snapshot().aggregates,
    };
  }
  fakeEnsureWorld(locationKey);
  const entered = fakeStoredWorldOf(locationKey)!;
  world = entered;
  standTestHeroBack(entered);
  const next = structuredClone(s.progress.state);
  next.presence = presenceOn(entered);
  s.progress = { revision: s.progress.revision + 1, state: next };
  return {
    ...base,
    result: 'applied' as const,
    hero: presenceOn(entered),
    aggregates: snapshot().aggregates,
  };
}

function handleWorld(envelope: PlayerEnvelope) {
  if (envelope.command.type === 'WORLD_ENTER') return enterFake(envelope);
  sentCommands.push(envelope);
  const s = store!;
  const base = { commandId: envelope.commandId, revealed: [], effects: [], events: [] };
  const conflict = s.progress.revision !== envelope.expectedRevision && 'REVISION_CONFLICT';
  const refused = world && (conflict || mapRefusal(s.progress.state.presence, envelope.command));
  if (refused || !world) {
    return {
      ...base,
      result: refused === 'REVISION_CONFLICT' ? ('conflict' as const) : ('rejected' as const),
      code: refused || 'NO_WORLD',
      hero: null,
      aggregates: snapshot().aggregates,
    };
  }
  const payload = envelope.command.payload as {
    target: { columnIndex: number; rowIndex: number };
    coordinates: { columnIndex: number; rowIndex: number };
    actionType: never;
    toolKey: string;
    challengeId: string;
    answer: number;
    client?: WorldClientHint;
  };
  const run = {
    world,
    progress: s.progress.state,
    inventory: s.inventory.state,
    heroId: s.heroId,
    now: Date.now(),
    client: payload.client,
  };
  const type = envelope.command.type;
  const finders = fakeFinders(run.world);
  if (type === 'WORLD_BATTLE') return battleFake(envelope, base, { ...run, ...finders });
  if (type === 'WORLD_TRAVEL' || type === 'WORLD_PORTAL_ENTER') {
    const travelRun = { ...run, ...finders };
    const via = (envelope.command.payload as { via: Parameters<typeof travelWorld>[1] }).via;
    const outcome =
      type === 'WORLD_TRAVEL' ? travelWorld(travelRun, via) : enterPortalWorld(travelRun);
    return travelFake(base, run.world, outcome);
  }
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
            ? closePortalWorld({ ...run, ...finders })
            : tickWorld(run));
  let walk = movement?.kind === 'walk' ? movement.walk : undefined;
  if (outcome.ok && walk?.stopReason === 'MAP_CONNECTOR') {
    const crossed = travelWorld({ ...run, ...finders, ...outcome }, { kind: 'exit' });
    if (crossed.ok) {
      return {
        ...travelFake(base, run.world, crossed),
        events: [...outcome.events, ...crossed.events],
        effects: [...outcome.effects, ...crossed.effects],
        walk,
      };
    }
    walk = { steps: walk.steps, stopReason: 'TRAVEL_REFUSED', code: crossed.code };
  }
  const reply = { ...base, walk, events: outcome.events, effects: outcome.effects };
  if (!outcome.ok) {
    return {
      ...reply,
      result: 'rejected' as const,
      code: outcome.code,
      hero: presenceOn(run.world),
      aggregates: snapshot().aggregates,
    };
  }
  saveFakeWorld(outcome.world, outcome);
  return {
    ...reply,
    touched: (outcome.touched ?? []).map(fixtureWorldDocument),
    revealed: revealedCellsOf(outcome.world, previouslyHidden, 'PLAYER'),
    engagement: clientEngagement(outcome.world),
    result: 'applied' as const,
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
  world: clientWorld(held),
});

function saveFakeWorld(
  next: ServerWorld,
  outcome: {
    progress: Store['progress']['state'];
    inventory: Store['inventory']['state'];
    touched?: readonly ServerWorld[];
  },
) {
  const s = store!;
  world = next;
  for (const held of [next, ...(outcome.touched ?? [])]) storedWorlds.set(held.mapId, held);
  s.progress = { revision: s.progress.revision + 1, state: outcome.progress };
  if (outcome.inventory !== s.inventory.state) {
    s.inventory = { revision: s.inventory.revision + 1, state: outcome.inventory };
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
  base: { commandId: string; revealed: never[]; effects: never[]; events: never[] },
  origin: ServerWorld,
  outcome: ReturnType<typeof travelWorld>,
) {
  if (!outcome.ok) {
    return {
      ...base,
      events: outcome.events,
      effects: outcome.effects,
      result: 'rejected' as const,
      code: outcome.code,
      hero: presenceOn(origin),
      aggregates: snapshot().aggregates,
    };
  }
  const travel = saveFakeTravel(outcome);
  return {
    ...base,
    events: outcome.events,
    effects: outcome.effects,
    result: 'applied' as const,
    hero: presenceOn(outcome.destination),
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
      hero: null,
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
      world: clientWorld(destination),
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
    aggregates: snapshot().aggregates,
  };
}

export const fakeCurrentWorld = (): ServerWorld | null => world;

export function fakeHeroId(): string {
  return store!.heroId;
}
