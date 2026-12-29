import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { freeCellNear } from '../world/cell-entry';
import { arrivalStream, changeBoard, refuse } from '../world/change-board';
import { boardAt, heroJourneyOf, visitExitOf } from '../world/journey';
import { transitionCrossingRefusal, type AllowedTransition } from '../world/resolve-transition';
import { consumeOrigin } from '../world/single-use-entrance';
import { boardCellsWithTokens } from '../world/token-commands';
import { passVisit } from '../world/travel';
import type { GateTarget, TravelOutcome, TravelRun } from '../world/travel-types';

export function leaveDelve(
  run: TravelRun,
  heroAt: IHexCoordinates,
  exit: GateTarget,
  { contract }: AllowedTransition,
): TravelOutcome {
  const { world, progress, inventory } = run;
  const visit = passVisit(run, exit, 'LEAVE_DELVE');
  if (!visit.ok) return refuse(visit.code, visit.events);
  const back = visitExitOf(heroJourneyOf(progress, world));
  const destination = back && boardAt(run, back);
  if (!back?.cell || !destination) return refuse('NO_WORLD');
  const forbidden = transitionCrossingRefusal(contract, world.locationKey, back.board);
  if (forbidden) return refuse(forbidden);
  const arrival = freeCellNear(
    boardCellsWithTokens(destination.map),
    back.cell,
    arrivalStream(destination, progress),
  );
  if (!arrival) return refuse('NO_ARRIVAL');
  const returned = { ...structuredClone(progress), delves: visit.delves };
  const consumed = consumeOrigin(run, destination, 'LEAVE_DELVE', returned);
  return changeBoard(run, {
    to: back.board,
    destination,
    arrival,
    leftAt: heroAt,
    via: 'portal',
    progress: returned,
    inventory,
    events: [...visit.events, ...consumed],
    effects: [],
  });
}
