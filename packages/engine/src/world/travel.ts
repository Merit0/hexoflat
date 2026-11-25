import { EHexobjectGroup, type THexobject } from '../abstraction/hexobject-abstraction';
import { delveProfileForBoard } from '../content/delves';
import {
  executeDelveCommand,
  type DelveContext,
  type DelveOutcome,
} from '../delves/delve-commands';
import {
  arriveAtLevel,
  currentLevelOf,
  delveEntranceId,
  openDelveAt,
} from '../delves/delve-record';
import { gateConnects } from '../dimensions/world-connections';
import { LOCATION_DIMENSIONS } from '../registry/location-key';
import { heroFogRadius } from '../map/hero-fog';
import type { ExitSide } from '../boards/exits';
import { planBoardCrossing } from '../hero-movement/board-crossing';
import { objectActionDestination, objectTransitionRefusal } from '../map/object-transition';
import { EHexActionType } from '../enums/hex-action-type';
import type { DomainEvent } from '../commands/types';
import { gameDayAt } from '../game-day/game-day';
import type { InventoryState } from '../inventory/inventory-state';
import type { ProgressState } from '../aggregates/progress-state';
import { revealAroundHero, revealEntryTile } from '../map/fog-service';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type { HexTileModel } from '../map/models/hex-tile-model';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import type { BoardKind } from '../registry/board-kind';
import { MapRegistry, type LocationKey } from '../registry/world-map-registry';
import { assertNever } from '../utils/assert-never';
import { deriveStream } from '../utils/random-seeded';
import { coordinateKey } from '../utils/hex-utils';
import { createDelveWorld } from './delve-world';
import { isExhausted } from './exhaustion';
import { findArrivalHex, findEntryHex } from './hero-placement';
import { respawnWorld } from './respawn-world';
import type { ServerWorld } from './server-world';
import type { WorldEffect } from './server-ports';
import { closePortalIfOpen } from '../portal/apply-portal';
import type { TravelArrival, TravelOutcome, TravelRun, TravelVia } from './travel-types';
import { removeClosedPortals } from './world-leave';
import { actWorld } from './world-commands';

export type { TravelOutcome, TravelRun, TravelVia } from './travel-types';

type TravelRefusal = Extract<TravelOutcome, { ok: false }>;
type DelveEntry = Extract<DelveOutcome, { ok: true }>['entered'];

interface Route {
  ok: true;
  to: LocationKey;
  arrivalSide: ExitSide | null;
  resting: IHexCoordinates | null;
  entered: DelveEntry;
  progress: ProgressState;
  inventory: InventoryState;
  events: DomainEvent[];
  effects: WorldEffect[];
}

function refuse(
  code: string,
  events: DomainEvent[] = [],
  effects: WorldEffect[] = [],
): TravelRefusal {
  return { ok: false, code, events, effects };
}

function travellingHero(heroId: string, position: IHexCoordinates, progress: ProgressState) {
  return {
    id: heroId,
    controlledBy: null,
    coordinates: { ...position },
    heroSteps: progress.steps,
    portal: progress.portal,
  };
}

function crossEdge(run: TravelRun, position: IHexCoordinates): Route | TravelRefusal {
  const { world } = run;
  const plan = planBoardCrossing(world.map, position, world.locationKey, {
    combatActive: false,
    isLocationSealed: () => false,
  });
  if (!plan.ok) return refuse(plan.reason);
  const { to, arrivalSide, restingSpot } = plan.crossing;
  if (LOCATION_DIMENSIONS[world.locationKey] !== LOCATION_DIMENSIONS[to])
    return refuse('DIMENSION_RELATION_FORBIDDEN');
  return {
    ok: true,
    to,
    arrivalSide,
    resting: restingSpot,
    entered: null,
    progress: structuredClone(run.progress),
    inventory: run.inventory,
    events: [],
    effects: [],
  };
}

function passDelveGate(run: TravelRun, tile: HexTileModel, to: LocationKey): DelveOutcome | null {
  const { world, progress, heroId, now } = run;
  const profile = delveProfileForBoard(to, delveProfileIdOf(tile.hexobject));
  const ctx: DelveContext = {
    dayId: gameDayAt(progress.day, now).day.id,
    mapId: world.mapId,
    secret: world.worldSeed,
    profile,
    holdsLevel: (mapId) => run.loadById(mapId) !== null,
  };
  if (profile) {
    const entranceId = delveEntranceId(world.locationKey, tile.coordinates);
    const command = { type: 'ENTER_DELVE', payload: { heroId, entranceId } } as const;
    return executeDelveCommand(progress.delves, command, ctx);
  }
  if (!openDelveAt(progress.delves, world.mapId)) return null;
  return executeDelveCommand(progress.delves, { type: 'LEAVE_DELVE', payload: { heroId } }, ctx);
}

function passGate(
  run: TravelRun,
  position: IHexCoordinates,
  coordinates: IHexCoordinates,
): Route | TravelRefusal {
  const { world, heroId, now } = run;
  const tile = world.map.tiles.find(
    (candidate) => coordinateKey(candidate.coordinates) === coordinateKey(coordinates),
  );
  const enter = objectActionDestination(tile?.hexobject, EHexActionType.ENTER);
  if (!tile || enter?.type !== 'WORLD') return refuse('NOT_A_GATE');
  const blocked = objectTransitionRefusal(
    tile,
    position,
    !!world.engagement,
    EHexActionType.ENTER,
    HEXOBJECT_KEYS.HAND,
    true,
  );
  if (blocked) return refuse(blocked);
  const to = enter.locationKey;
  if (!gateConnects(world.locationKey, to, tile.hexobject!.hexobjectKey))
    return refuse('DIMENSION_RELATION_FORBIDDEN');
  const delve = passDelveGate(run, tile, to);
  if (delve && !delve.ok) return refuse(delve.code, delve.events);
  const charge = actWorld(run, {
    heroId,
    coordinates,
    actionType: EHexActionType.ENTER,
    toolKey: HEXOBJECT_KEYS.HAND,
    now,
  });
  if (!charge.ok) return refuse(charge.code, charge.events, charge.effects);
  return {
    ok: true,
    to,
    arrivalSide: null,
    resting: null,
    entered: delve?.entered ?? null,
    progress: delve ? { ...charge.progress, delves: delve.delves } : charge.progress,
    inventory: charge.inventory,
    events: [...charge.events, ...(delve?.events ?? [])],
    effects: charge.effects,
  };
}

function destinationOf(run: TravelRun, { to, entered }: Route): ServerWorld {
  if (!entered) return run.loadStored(to) ?? run.create(to);
  if (entered.fresh) return createDelveWorld(entered.record, run.heroId);
  return run.loadById(currentLevelOf(entered.record).mapId)!;
}

function arrivalHex(
  run: TravelRun,
  { to, arrivalSide, entered, progress }: Route,
  destination: ServerWorld,
): IHexCoordinates {
  const random = () => deriveStream(destination.worldSeed, `arrive:${progress.steps}`);
  const found =
    entered && !entered.fresh
      ? destination.heroCoordinates
      : arrivalSide
        ? findArrivalHex(destination.map, arrivalSide, random())
        : findEntryHex(destination.map, to, random(), run.world.locationKey);
  return { ...(found ?? destination.heroCoordinates ?? { columnIndex: 0, rowIndex: 0 }) };
}

export function travelWorld(run: TravelRun, via: TravelVia): TravelOutcome {
  const { world: departed, heroId } = run;
  const position = departed.heroCoordinates;
  if (!position) return refuse('NO_POSITION');
  if (departed.battle) return refuse('BATTLE_OPEN');
  const route =
    via.kind === 'exit' ? crossEdge(run, position) : passGate(run, position, via.coordinates);
  if (!route.ok) return route;
  const { to, progress, inventory, effects, events } = route;

  const hero = travellingHero(heroId, position, progress);
  const closure = closePortalIfOpen({ map: departed.map, heroes: { [heroId]: hero } }, heroId, {
    kind: 'GATE',
  });
  progress.portal = hero.portal;
  events.push(...closure);

  const destination = destinationOf(run, route);
  const touched = removeClosedPortals(closure, [departed, destination], run);
  departed.heroCoordinates = { ...(route.resting ?? position) };
  destination.heroCoordinates = arrivalHex(run, route, destination);
  revealAroundHero(destination.map, destination.heroCoordinates, heroFogRadius(inventory));
  revealEntryTile(destination.map);
  if (route.entered?.fresh && progress.delves)
    progress.delves = arriveAtLevel(
      progress.delves,
      route.entered.record,
      destination.heroCoordinates,
    );

  if (countsAsTrip(MapRegistry.get(to).boardKind)) progress.trips += 1;
  progress.presence = {
    locationKey: to,
    mapId: destination.mapId,
    coordinates: { ...destination.heroCoordinates },
  };
  events.push({
    type: 'WORLD_TRAVELLED',
    payload: { heroId, from: departed.locationKey, to, via: via.kind },
  });
  const arrival: TravelArrival = {
    ok: true,
    departed,
    destination,
    replaced: null,
    touched,
    progress,
    inventory,
    events,
    effects,
  };
  return isExhausted(destination, progress) ? exhaustedOnArrival(run, arrival) : arrival;
}

function exhaustedOnArrival(run: TravelRun, arrival: TravelArrival): TravelOutcome {
  const { departed, destination: world, progress, inventory } = arrival;
  const respawn = respawnWorld({ ...run, world, progress, inventory }, 'EXHAUSTED');
  if (!respawn.ok) return respawn;
  const { destination } = respawn;
  return {
    ...arrival,
    departed,
    destination,
    touched: [...arrival.touched, ...respawn.touched].filter((other) => other !== destination),
    progress: respawn.progress,
    events: [...arrival.events, ...respawn.events],
  };
}

function delveProfileIdOf(object: THexobject | null | undefined): string | undefined {
  return object?.groupType === EHexobjectGroup.CONSTRUCTION
    ? object.construction.delveProfileId
    : undefined;
}

function countsAsTrip(kind: BoardKind): boolean {
  switch (kind) {
    case 'DUNGEON':
      return true;
    case 'STATIC':
      return false;
    default:
      return assertNever(kind);
  }
}
