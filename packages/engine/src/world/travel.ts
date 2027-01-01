import { EHexobjectGroup, type THexobject } from '../abstraction/hexobject-abstraction';
import { DELVE_PROFILES, type DelveProfile } from '../content/delves';
import {
  executeDelveCommand,
  type DelveCommand,
  type DelveContext,
  type DelveOutcome,
} from '../delves/delve-commands';
import { delveEntranceId } from '../delves/delve-record';
import { LOCATION_DIMENSIONS, isSurfaceLocation } from '../registry/location-key';
import { OPPOSITE_SIDE } from '../boards/exits';
import { planBoardCrossing, type BoardCrossing } from '../hero-movement/board-crossing';
import { gameDayAt } from '../game-day/game-day';
import { arrivalStream, changeBoard, refuse } from './change-board';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { findArrivalHex, restingArrivalHex, seamArrivalHex } from './hero-placement';
import { heroCellOf } from './hero-presence';
import type { ServerWorld } from './server-world';
import type { GateTarget, TravelOutcome, TravelRun } from './travel-types';
import { worldBattleOpen } from './world-commands';
import { singleUseOriginOf } from './single-use-entrance';
import { boardCellsWithTokens } from './token-commands';

export type { TravelOutcome, TravelRun } from './travel-types';

export function passVisit(
  run: TravelRun,
  { token, cell }: GateTarget,
  command: 'ENTER_DELVE' | 'LEAVE_DELVE',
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

function connectorArrival(
  { progress }: TravelRun,
  { arrivalSide }: BoardCrossing,
  crossedAt: IHexCoordinates,
  destination: ServerWorld,
): IHexCoordinates | null {
  const board = boardCellsWithTokens(destination.map);
  return (
    seamArrivalHex(board, crossedAt, OPPOSITE_SIDE[arrivalSide]) ??
    findArrivalHex(destination.map, arrivalSide, arrivalStream(destination, progress)) ??
    restingArrivalHex(destination)
  );
}

export function travelWorld(run: TravelRun): TravelOutcome {
  const { world: departed, progress, inventory } = run;
  const position = heroCellOf(departed);
  if (!position) return refuse('NO_POSITION');
  if (worldBattleOpen(departed)) return refuse('BATTLE_OPEN');
  const plan = planBoardCrossing(departed.map, position, departed.locationKey, {
    combatActive: false,
  });
  if (!plan.ok) return refuse(plan.reason);
  const { crossing } = plan;
  const { to, restingSpot } = crossing;
  if (LOCATION_DIMENSIONS[departed.locationKey] !== LOCATION_DIMENSIONS[to])
    return refuse('DIMENSION_RELATION_FORBIDDEN');
  if (!isSurfaceLocation(to)) return refuse('NO_WORLD');
  const destination = run.loadStored(to) ?? run.create(to);
  const arrival = connectorArrival(run, crossing, position, destination);
  if (!arrival) return refuse('NO_ARRIVAL');
  return changeBoard(run, {
    to,
    destination,
    arrival,
    leftAt: restingSpot ?? position,
    via: 'exit',
    progress: structuredClone(progress),
    inventory,
    events: [],
    effects: [],
  });
}

function entranceProfile(object: THexobject | null | undefined): DelveProfile | null {
  const id =
    object?.groupType === EHexobjectGroup.CONSTRUCTION
      ? object.construction.delveProfileId
      : undefined;
  return DELVE_PROFILES.find((profile) => profile.id === id) ?? null;
}
