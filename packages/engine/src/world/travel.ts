import { secretPathFailed } from '../delves/secret-path';
import { EHexobjectGroup, type THexobject } from '../abstraction/hexobject-abstraction';
import { DELVE_PROFILES, type DelveProfile } from '../content/delves';
import {
  executeDelveCommand,
  type DelveCommand,
  type DelveContext,
  type DelveOutcome,
} from '../delves/delve-commands';
import { currentLevelOf, delveEntranceId, releasedLevels } from '../delves/delve-record';
import { DELVE_LOCATION, LOCATION_DIMENSIONS, isSurfaceLocation } from '../registry/location-key';
import { OPPOSITE_SIDE, type ExitSide } from '../boards/exits';
import { seamArrivalHex } from '../boards/board-seams';
import { planBoardCrossing } from '../hero-movement/board-crossing';
import { objectActionDestination, objectTransitionRefusal } from '../map/object-transition';
import { EHexActionType } from '../enums/hex-action-type';
import type { DomainEvent } from '../commands/types';
import { gameDayAt } from '../game-day/game-day';
import { discardClosedDelveKeys } from '../delves/delve-keys';
import type { InventoryState } from '../inventory/inventory-state';
import type { ProgressState } from '../aggregates/progress-state';
import { revealForHero } from './hero-sight-reveal';
import { freeCellNear } from '../boards/board-queries';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type { HexTileModel } from '../map/models/hex-tile-model';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import type { BoardKind } from '../registry/board-kind';
import { MapRegistry, type LocationKey } from '../registry/world-map-registry';
import { assertNever } from '../utils/assert-never';
import { deriveStream } from '../utils/random-seeded';
import { coordinateKey } from '../utils/hex-utils';
import { createDelveWorld } from './delve-world';
import { ensureDelveEntryPuzzle } from './delve-entry-puzzle';
import { findArrivalHex, findEntryHex } from './hero-placement';
import { presenceOn, requireArrival } from './board-arrival';
import {
  closedVisitBoards,
  heroJourneyOf,
  levelUpOf,
  visitExitOf,
  type JourneyFrame,
} from './journey';
import { carryHero, heroCellOf } from './hero-presence';
import type { ServerWorld } from './server-world';
import type { WorldEffect } from './server-ports';
import { closePortalIfOpen } from '../portal/apply-portal';
import type { TravelOutcome, TravelRun, TravelVia } from './travel-types';
import { removeClosedPortals } from './world-leave';
import { actWorld, worldBattleOpen } from './world-commands';
import {
  resolveTransition,
  transitionCrossingRefusal,
  type TransitionSource,
  type VisitCommand,
} from './resolve-transition';
import { boardCellsWithTokens, tokenOn } from './token-commands';

export type { TravelOutcome, TravelRun, TravelVia } from './travel-types';

type TravelRefusal = Extract<TravelOutcome, { ok: false }>;
type DelveEntry = Extract<DelveOutcome, { ok: true }>['entered'];

interface Route {
  ok: true;
  to: LocationKey;
  arrivalSide: ExitSide | null;
  crossedAt: IHexCoordinates | null;
  resting: IHexCoordinates | null;
  entered: DelveEntry;
  back: JourneyFrame | null;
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
    entered: null,
    back: null,
    progress: structuredClone(run.progress),
    inventory: run.inventory,
    events: [],
    effects: [],
  };
}

function passVisit(run: TravelRun, tile: HexTileModel, command: VisitCommand): DelveOutcome {
  const { world, heroId, now, progress } = run;
  const ctx: DelveContext = {
    dayId: gameDayAt(progress.day, now).day.id,
    delveAccess: run.delveAccess,
    entryPuzzleFailed: secretPathFailed(world.entryPuzzle),
    mapId: world.mapId,
    secret: world.worldSeed,
    profile: entranceProfile(tokenOn(world.map, tile)),
    holdsLevel: (mapId) => run.loadById(mapId) !== null,
  };
  const delveCommand: DelveCommand =
    command === 'ENTER_DELVE'
      ? {
          type: command,
          payload: { heroId, entranceId: delveEntranceId(world.locationKey, tile.coordinates) },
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
  const enter = objectActionDestination(
    tile ? tokenOn(world.map, tile) : undefined,
    EHexActionType.ENTER,
  );
  if (!tile || enter?.type !== 'WORLD') return refuse('NOT_A_GATE');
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
  const transition = resolveTransition(world.map, tile, {
    locationKey: world.locationKey,
    mapId: world.mapId,
    delves: run.progress.delves,
  });
  if (!transition.ok) return refuse(transition.code);
  const { source, contract } = transition;
  const delve = source.kind === 'VISIT' ? passVisit(run, tile, source.command) : null;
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
  const world = mapId ? run.loadById(mapId) : null;
  if (world) ensureDelveEntryPuzzle(world, entered.record);
  return world;
}

function seamArrival(
  destination: ServerWorld,
  arrivalSide: ExitSide,
  crossedAt: IHexCoordinates | null,
): IHexCoordinates | null {
  if (!crossedAt) return null;
  const { map } = destination;
  return seamArrivalHex(boardCellsWithTokens(map), map, crossedAt, OPPOSITE_SIDE[arrivalSide]);
}

function arrivalHex(
  run: TravelRun,
  { to, arrivalSide, crossedAt, entered, back, progress }: Route,
  destination: ServerWorld,
): IHexCoordinates {
  const random = () => deriveStream(destination.worldSeed, `arrive:${progress.steps}`);
  const cameFrom = run.world.locationKey === to ? undefined : run.world.locationKey;
  const beside = back?.cell ? freeCellNear(destination.map, back.cell, random()) : null;
  const resumed =
    entered && (!entered.fresh || destination.entryPuzzle) ? destination.heroCoordinates : null;
  const found =
    beside ??
    resumed ??
    (arrivalSide
      ? (seamArrival(destination, arrivalSide, crossedAt) ??
        findArrivalHex(destination.map, arrivalSide, random()))
      : findEntryHex(destination.map, to, random(), cameFrom));
  return { ...requireArrival(found ?? destination.heroCoordinates, 'TRAVEL', destination) };
}

export function travelWorld(run: TravelRun, via: TravelVia): TravelOutcome {
  const { world: departed, heroId } = run;
  const position = heroCellOf(departed);
  if (!position) return refuse('NO_POSITION');
  if (worldBattleOpen(departed)) return refuse('BATTLE_OPEN');
  const route =
    via.kind === 'exit' ? crossEdge(run, position) : passGate(run, position, via.coordinates);
  if (!route.ok) return route;
  const { to, progress, inventory, effects, events } = route;

  const destination = destinationOf(run, route);
  if (!destination) return refuse('NO_WORLD');
  const hero = travellingHero(heroId, position, progress);
  const closure = closePortalIfOpen({ map: departed.map, heroes: { [heroId]: hero } }, heroId, {
    kind: 'GATE',
  });
  progress.portal = hero.portal;
  events.push(...closure);

  const touched = removeClosedPortals(closure, [departed, destination], run);
  const arrival = arrivalHex(run, route, destination);
  departed.heroCoordinates = { ...(route.resting ?? position) };
  carryHero(destination, arrival);
  const fog = revealForHero(destination, arrival, inventory, 'arrival');

  if (departed.locationKey !== to && countsAsTrip(MapRegistry.get(to).boardKind))
    progress.trips += 1;
  progress.presence = { ...presenceOn(destination), locationKey: to };
  events.push({
    type: 'WORLD_TRAVELLED',
    payload: { heroId, from: departed.locationKey, to, via: via.kind },
  });
  events.push(...fog);
  const removed = closedVisitBoards(releasedLevels(events), departed, progress);
  return {
    ok: true,
    departed,
    destination,
    removed,
    touched,
    progress,
    inventory: discardClosedDelveKeys(inventory, removed, events),
    events,
    effects,
  };
}

function entranceProfile(object: THexobject | null | undefined): DelveProfile | null {
  const id =
    object?.groupType === EHexobjectGroup.CONSTRUCTION
      ? object.construction.delveProfileId
      : undefined;
  return DELVE_PROFILES.find((profile) => profile.id === id) ?? null;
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
