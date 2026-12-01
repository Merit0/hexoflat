import { secretPathFailed } from '../delves/secret-path';
import { EHexobjectGroup, type THexobject } from '../abstraction/hexobject-abstraction';
import { DELVE_PROFILES, type DelveProfile } from '../content/delves';
import {
  executeDelveCommand,
  upwardCommandAt,
  type DelveContext,
  type DelveOutcome,
} from '../delves/delve-commands';
import {
  currentLevelOf,
  delveEntranceHex,
  delveEntranceId,
  delveEntranceLocation,
} from '../delves/delve-record';
import { gateConnects } from '../dimensions/world-connections';
import {
  DELVE_LOCATION,
  LOCATION_DIMENSIONS,
  isDelveLocation,
  isSurfaceLocation,
} from '../registry/location-key';
import { heroFogRadius } from '../map/hero-fog';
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
import { revealAroundHero, revealEntryTile } from '../map/fog-service';
import { findFreeHexNear } from '../map/free-hex-finder';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type { HexTileModel } from '../map/models/hex-tile-model';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import type { BoardKind } from '../registry/board-kind';
import { MapRegistry, type LocationKey } from '../registry/world-map-registry';
import { assertNever } from '../utils/assert-never';
import { deriveStream } from '../utils/random-seeded';
import { coordinateKey } from '../utils/hex-utils';
import { createDelveWorld, removedWorlds } from './delve-world';
import { ensureDelveEntryPuzzle } from './delve-entry-puzzle';
import { withLegacyBossVictory } from './delve-boss';
import { findArrivalHex, findEntryHex } from './hero-placement';
import type { ServerWorld } from './server-world';
import type { WorldEffect } from './server-ports';
import { closePortalIfOpen } from '../portal/apply-portal';
import type { TravelOutcome, TravelRun, TravelVia } from './travel-types';
import { removeClosedPortals } from './world-leave';
import { actWorld, worldBattleOpen } from './world-commands';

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
  left: string | null;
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
    left: null,
    progress: structuredClone(run.progress),
    inventory: run.inventory,
    events: [],
    effects: [],
  };
}

function passDelveGate(run: TravelRun, tile: HexTileModel, to: LocationKey): DelveOutcome | null {
  const { world, heroId, now } = run;
  const progress = withLegacyBossVictory(run.progress, run);
  const ctx: DelveContext = {
    dayId: gameDayAt(progress.day, now).day.id,
    delveAccess: run.delveAccess,
    entryPuzzleFailed: secretPathFailed(world.entryPuzzle),
    mapId: world.mapId,
    secret: world.worldSeed,
    profile: entranceProfile(tile.hexobject),
    holdsLevel: (mapId) => run.loadById(mapId) !== null,
  };
  if (isDelveLocation(to) && isSurfaceLocation(world.locationKey)) {
    const entranceId = delveEntranceId(world.locationKey, tile.coordinates);
    const command = { type: 'ENTER_DELVE', payload: { heroId, entranceId } } as const;
    return executeDelveCommand(progress.delves, command, ctx);
  }
  if (tile.hexobject?.hexobjectKey === HEXOBJECT_KEYS.DELVE_EXIT_PORTAL)
    return executeDelveCommand(
      progress.delves,
      { type: 'EXIT_BOSS_DELVE', payload: { heroId } },
      ctx,
    );
  const type = isDelveLocation(to)
    ? 'DESCEND_DELVE'
    : upwardCommandAt(progress.delves, world.mapId);
  return type ? executeDelveCommand(progress.delves, { type, payload: { heroId } }, ctx) : null;
}

function reachedLocation(gate: LocationKey, delve: DelveOutcome | null): LocationKey {
  if (!delve?.ok) return gate;
  if (delve.entered) return DELVE_LOCATION;
  return delve.left ? delveEntranceLocation(delve.left) : gate;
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
    to: reachedLocation(to, delve),
    arrivalSide: null,
    crossedAt: null,
    resting: null,
    entered: delve?.entered ?? null,
    left: delve?.left ?? null,
    progress: delve ? { ...charge.progress, delves: delve.delves } : charge.progress,
    inventory: charge.inventory,
    events: [...charge.events, ...(delve?.events ?? [])],
    effects: charge.effects,
  };
}

function destinationOf(run: TravelRun, { to, entered }: Route): ServerWorld | null {
  if (!entered) return isSurfaceLocation(to) ? (run.loadStored(to) ?? run.create(to)) : null;
  if (entered.fresh) return createDelveWorld(entered.record, run.heroId);
  const world = run.loadById(currentLevelOf(entered.record).mapId);
  if (world) ensureDelveEntryPuzzle(world, entered.record);
  return world;
}

function seamArrival(
  destination: ServerWorld,
  arrivalSide: ExitSide,
  crossedAt: IHexCoordinates | null,
): IHexCoordinates | null {
  return crossedAt ? seamArrivalHex(destination.map, crossedAt, OPPOSITE_SIDE[arrivalSide]) : null;
}

function arrivalHex(
  run: TravelRun,
  { to, arrivalSide, crossedAt, entered, left, progress }: Route,
  destination: ServerWorld,
): IHexCoordinates {
  const random = () => deriveStream(destination.worldSeed, `arrive:${progress.steps}`);
  const cameFrom = run.world.locationKey === to ? undefined : run.world.locationKey;
  const beside = left ? findFreeHexNear(destination.map, delveEntranceHex(left), random()) : null;
  const resumed =
    entered && (!entered.fresh || destination.entryPuzzle) ? destination.heroCoordinates : null;
  const found =
    beside ??
    resumed ??
    (arrivalSide
      ? (seamArrival(destination, arrivalSide, crossedAt) ??
        findArrivalHex(destination.map, arrivalSide, random()))
      : findEntryHex(destination.map, to, random(), cameFrom));
  return { ...(found ?? destination.heroCoordinates ?? { columnIndex: 0, rowIndex: 0 }) };
}

export function travelWorld(run: TravelRun, via: TravelVia): TravelOutcome {
  const { world: departed, heroId } = run;
  const position = departed.heroCoordinates;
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
  departed.heroCoordinates = { ...(route.resting ?? position) };
  destination.heroCoordinates = arrivalHex(run, route, destination);
  revealAroundHero(destination.map, destination.heroCoordinates, heroFogRadius(inventory));
  revealEntryTile(destination.map);

  if (departed.locationKey !== to && countsAsTrip(MapRegistry.get(to).boardKind))
    progress.trips += 1;
  progress.presence = {
    locationKey: to,
    mapId: destination.mapId,
    coordinates: { ...destination.heroCoordinates },
  };
  events.push({
    type: 'WORLD_TRAVELLED',
    payload: { heroId, from: departed.locationKey, to, via: via.kind },
  });
  const removed = removedWorlds(departed, progress.delves, events);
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
