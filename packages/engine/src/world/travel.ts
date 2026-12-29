import { EHexobjectGroup, type THexobject } from '../abstraction/hexobject-abstraction';
import { DELVE_PROFILES, type DelveProfile } from '../content/delves';
import {
  executeDelveCommand,
  type DelveCommand,
  type DelveContext,
  type DelveOutcome,
} from '../delves/delve-commands';
import { currentLevelOf, delveEntranceId } from '../delves/delve-record';
import { DELVE_LOCATION, LOCATION_DIMENSIONS, isSurfaceLocation } from '../registry/location-key';
import { OPPOSITE_SIDE, type ExitSide } from '../boards/exits';
import { planBoardCrossing } from '../hero-movement/board-crossing';
import { objectActionDestination, objectTransitionRefusal } from '../map/object-transition';
import { EHexActionType } from '../enums/hex-action-type';
import type { DomainEvent } from '../commands/types';
import { gameDayAt } from '../game-day/game-day';
import type { InventoryState } from '../inventory/inventory-state';
import type { ProgressState } from '../aggregates/progress-state';
import { arrivalStream, changeBoard, refuse } from './change-board';
import { freeCellNear } from './cell-entry';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import type { LocationKey } from '../registry/world-map-registry';
import { coordinateKey } from '../utils/hex-utils';
import { createDelveWorld } from './delve-world';
import { findArrivalHex, findEntryHex, seamArrivalHex } from './hero-placement';
import { requireArrival } from './board-arrival';
import { heroJourneyOf, levelUpOf, visitExitOf, type JourneyFrame } from './journey';
import { heroCellOf } from './hero-presence';
import { explorerOf } from './game-boards';
import type { ServerWorld } from './server-world';
import type { WorldEffect } from './server-ports';
import type {
  GateTarget,
  TravelOutcome,
  TravelRefusal,
  TravelRun,
  TravelVia,
} from './travel-types';
import { actWorld, worldBattleOpen } from './world-commands';
import {
  resolveTransition,
  transitionCrossingRefusal,
  type TransitionSource,
  type VisitCommand,
} from './resolve-transition';
import { consumeOrigin, singleUseOriginOf } from './single-use-entrance';
import { boardCellsWithTokens, behaviorOn } from './token-commands';

export type { TravelOutcome, TravelRun, TravelVia } from './travel-types';

type DelveEntry = Extract<DelveOutcome, { ok: true }>['entered'];

interface Route {
  ok: true;
  to: LocationKey;
  arrivalSide: ExitSide | null;
  crossedAt: IHexCoordinates | null;
  resting: IHexCoordinates | null;
  visit: VisitCommand | null;
  entered: DelveEntry;
  back: JourneyFrame | null;
  progress: ProgressState;
  inventory: InventoryState;
  events: DomainEvent[];
  effects: WorldEffect[];
}

function crossEdge(run: TravelRun, position: IHexCoordinates): Route | TravelRefusal {
  const { world } = run;
  const plan = planBoardCrossing(world.map, position, world.locationKey, {
    combatActive: false,
  });
  if (!plan.ok) return refuse(plan.reason);
  const { to, arrivalSide, restingSpot } = plan.crossing;
  if (LOCATION_DIMENSIONS[world.locationKey] !== LOCATION_DIMENSIONS[to])
    return refuse('DIMENSION_RELATION_FORBIDDEN');
  return {
    ok: true,
    to,
    arrivalSide,
    crossedAt: { ...position },
    resting: restingSpot,
    visit: null,
    entered: null,
    back: null,
    progress: structuredClone(run.progress),
    inventory: run.inventory,
    events: [],
    effects: [],
  };
}

export function passVisit(
  run: TravelRun,
  { token, cell }: GateTarget,
  command: VisitCommand,
): DelveOutcome {
  const { world, heroId, now, progress } = run;
  const ctx: DelveContext = {
    dayId: gameDayAt(progress.day, now).day.id,
    delveAccess: run.delveAccess,
    mapId: world.map.id,
    secret: world.worldSeed,
    profile: entranceProfile(token),
    originTokenId: singleUseOriginOf(world, token.id),
    holdsLevel: (mapId) => run.loadById(mapId) !== null,
  };
  const delveCommand: DelveCommand =
    command === 'ENTER_DELVE'
      ? {
          type: command,
          payload: { heroId, entranceId: delveEntranceId(world.locationKey, cell.coordinates) },
        }
      : { type: command, payload: { heroId } };
  return executeDelveCommand(progress.delves, delveCommand, ctx);
}

function returnFrame(
  run: TravelRun,
  source: TransitionSource,
  delve: DelveOutcome | null,
): JourneyFrame | null {
  if (source.kind !== 'VISIT' || !delve?.ok) return null;
  const journey = heroJourneyOf(run.progress, run.world);
  if (delve.left) return visitExitOf(journey);
  return source.command === 'ASCEND_DELVE' && delve.entered ? levelUpOf(journey) : null;
}

function reachedLocation(
  source: TransitionSource,
  delve: DelveOutcome | null,
  back: JourneyFrame | null,
): LocationKey | null {
  if (source.kind === 'BOARD') return source.board;
  if (delve?.ok && delve.left) return back?.board ?? null;
  return DELVE_LOCATION;
}

function passGate(
  run: TravelRun,
  position: IHexCoordinates,
  coordinates: IHexCoordinates,
): Route | TravelRefusal {
  const { world, heroId, now } = run;
  const tile = world.map.cells.find(
    (candidate) => coordinateKey(candidate.coordinates) === coordinateKey(coordinates),
  );
  if (!tile || !explorerOf(world.map).isExplored(tile.coordinates)) return refuse('HIDDEN');
  const gate = behaviorOn(world.map, tile);
  const enter = objectActionDestination(gate, EHexActionType.ENTER);
  if (!gate || enter?.type !== 'WORLD') return refuse('NOT_A_GATE');
  const blocked = objectTransitionRefusal(
    world.map,
    tile,
    position,
    !!world.engagement,
    EHexActionType.ENTER,
    HEXOBJECT_KEYS.HAND,
    true,
  );
  if (blocked) return refuse(blocked);
  const transition = resolveTransition(gate, {
    locationKey: world.locationKey,
    mapId: world.map.id,
    delves: run.progress.delves,
  });
  if (!transition.ok) return refuse(transition.code);
  const { source, contract } = transition;
  if (contract.to.source === 'BOARD') return refuse('NOT_A_GATE');
  const delve =
    source.kind === 'VISIT' ? passVisit(run, { token: gate, cell: tile }, source.command) : null;
  if (delve && !delve.ok) return refuse(delve.code, delve.events);
  const back = returnFrame(run, source, delve);
  const to = reachedLocation(source, delve, back);
  if (!to) return refuse('NO_WORLD');
  const crossing = transitionCrossingRefusal(contract, world.locationKey, to);
  if (crossing) return refuse(crossing);
  const charge = actWorld(
    run,
    {
      heroId,
      coordinates,
      actionType: EHexActionType.ENTER,
      toolKey: HEXOBJECT_KEYS.HAND,
      now,
    },
    true,
  );
  if (!charge.ok) return refuse(charge.code, charge.events, charge.effects);
  return {
    ok: true,
    to,
    arrivalSide: null,
    crossedAt: null,
    resting: null,
    visit: source.kind === 'VISIT' ? source.command : null,
    entered: delve?.entered ?? null,
    back,
    progress: delve ? { ...charge.progress, delves: delve.delves } : charge.progress,
    inventory: charge.inventory,
    events: [...charge.events, ...(delve?.events ?? [])],
    effects: charge.effects,
  };
}

function heldLevelId({ entered, back }: Route): string | null {
  if (back) return back.mapId;
  return entered ? currentLevelOf(entered.record).mapId : null;
}

function destinationOf(run: TravelRun, route: Route): ServerWorld | null {
  const { to, entered } = route;
  if (!entered) return isSurfaceLocation(to) ? (run.loadStored(to) ?? run.create(to)) : null;
  if (entered.fresh) return createDelveWorld(entered.record, run.heroId, run.inventory, run.game);
  const mapId = heldLevelId(route);
  return mapId ? run.loadById(mapId) : null;
}

function seamArrival(
  destination: ServerWorld,
  arrivalSide: ExitSide,
  crossedAt: IHexCoordinates | null,
): IHexCoordinates | null {
  if (!crossedAt) return null;
  return seamArrivalHex(
    boardCellsWithTokens(destination.map),
    crossedAt,
    OPPOSITE_SIDE[arrivalSide],
  );
}

function arrivalHex(
  run: TravelRun,
  { to, arrivalSide, crossedAt, entered, back, progress }: Route,
  destination: ServerWorld,
): IHexCoordinates {
  const random = () => arrivalStream(destination, progress);
  const cameFrom = run.world.locationKey === to ? undefined : run.world.locationKey;
  const beside = back?.cell
    ? freeCellNear(boardCellsWithTokens(destination.map), back.cell, random())
    : null;
  const resumed = entered && !entered.fresh ? destination.returnHex : null;
  const found =
    beside ??
    resumed ??
    (arrivalSide
      ? (seamArrival(destination, arrivalSide, crossedAt) ??
        findArrivalHex(destination.map, arrivalSide, random()))
      : findEntryHex(destination.map, to, random(), cameFrom));
  return { ...requireArrival(found ?? destination.returnHex, 'TRAVEL', destination) };
}

export function travelWorld(run: TravelRun, via: TravelVia): TravelOutcome {
  const { world: departed } = run;
  const position = heroCellOf(departed);
  if (!position) return refuse('NO_POSITION');
  if (worldBattleOpen(departed)) return refuse('BATTLE_OPEN');
  const route =
    via.kind === 'exit' ? crossEdge(run, position) : passGate(run, position, via.coordinates);
  if (!route.ok) return route;
  const destination = destinationOf(run, route);
  if (!destination) return refuse('NO_WORLD');
  const arrival = arrivalHex(run, route, destination);
  const consumed = route.visit ? consumeOrigin(run, destination, route.visit, route.progress) : [];
  return changeBoard(run, {
    ...route,
    events: [...route.events, ...consumed],
    destination,
    arrival,
    leftAt: route.resting ?? position,
    via: via.kind,
  });
}

function entranceProfile(object: THexobject | null | undefined): DelveProfile | null {
  const id =
    object?.groupType === EHexobjectGroup.CONSTRUCTION
      ? object.construction.delveProfileId
      : undefined;
  return DELVE_PROFILES.find((profile) => profile.id === id) ?? null;
}
