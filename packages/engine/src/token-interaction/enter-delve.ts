import { EHexobjectGroup, type THexobject } from '../abstraction/hexobject-abstraction';
import { knownDelveProfile } from '../content/delves';
import type { DelveOutcome } from '../delves/delve-commands';
import { currentLevelOf } from '../delves/delve-record';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { DELVE_LOCATION } from '../registry/location-key';
import { requireArrival } from '../world/board-arrival';
import { changeBoard, refuse } from '../world/change-board';
import { createDelveWorld } from '../world/delve-world';
import { returnHexOf } from '../world/hero-presence';
import type { ServerWorld } from '../world/server-world';
import { transitionCrossingRefusal, type AllowedTransition } from '../world/resolve-transition';
import { passVisit } from '../world/travel';
import type { GateTarget, TravelOutcome, TravelRun } from '../world/travel-types';

type EnteredDelve = Extract<DelveOutcome, { ok: true }>['entered'];

function hasKnownScheme(entrance: THexobject): boolean {
  const isConstruction = entrance.groupType === EHexobjectGroup.CONSTRUCTION;
  return isConstruction && knownDelveProfile(entrance.construction.delveProfileId) !== null;
}

function delveWorldOf(run: TravelRun, entered: EnteredDelve): ServerWorld | null {
  if (!entered) return null;
  const { record, fresh } = entered;
  if (fresh) return createDelveWorld(record, run.heroId, run.inventory, run.game);
  return run.loadById(currentLevelOf(record).mapId);
}

export function enterDelve(
  run: TravelRun,
  heroAt: IHexCoordinates,
  entrance: GateTarget,
  { contract }: AllowedTransition,
): TravelOutcome {
  const { locationKey } = run.world;
  if (!hasKnownScheme(entrance.token)) return refuse('UNKNOWN_DELVE_PROFILE');
  const forbidden = transitionCrossingRefusal(contract, locationKey, DELVE_LOCATION);
  if (forbidden) return refuse(forbidden);
  const visit = passVisit(run, entrance, 'ENTER_DELVE');
  if (!visit.ok) return refuse(visit.code, visit.events);
  const destination = delveWorldOf(run, visit.entered);
  if (!destination) return refuse('NO_WORLD');
  return changeBoard(run, {
    to: DELVE_LOCATION,
    destination,
    arrival: requireArrival(returnHexOf(destination), 'TRAVEL', destination),
    leftAt: heroAt,
    via: 'portal',
    progress: { ...structuredClone(run.progress), delves: visit.delves },
    inventory: run.inventory,
    events: [...visit.events],
    effects: [],
  });
}
