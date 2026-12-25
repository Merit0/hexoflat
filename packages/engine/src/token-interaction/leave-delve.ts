import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type { HexTileModel } from '../map/models/hex-tile-model';
import { freeCellNear } from '../world/cell-entry';
import { arrivalStream, changeBoard, refuse } from '../world/change-board';
import { boardAt, heroJourneyOf, visitExitOf } from '../world/journey';
import { boardCellsWithTokens } from '../world/token-commands';
import { passVisit } from '../world/travel';
import type { TravelOutcome, TravelRun } from '../world/travel-types';

export function leaveDelve(
  run: TravelRun,
  heroAt: IHexCoordinates,
  exit: HexTileModel,
): TravelOutcome {
  const { world, progress, inventory } = run;
  const visit = passVisit(run, exit, 'LEAVE_DELVE');
  if (!visit.ok) return refuse(visit.code, visit.events);
  const back = visitExitOf(heroJourneyOf(progress, world));
  const destination = back && boardAt(run, back);
  if (!back?.cell || !destination) return refuse('NO_WORLD');
  const arrival = freeCellNear(
    boardCellsWithTokens(destination.map),
    back.cell,
    arrivalStream(destination, progress),
  );
  if (!arrival) return refuse('NO_ARRIVAL');
  return changeBoard(run, {
    to: back.board,
    destination,
    arrival,
    leftAt: heroAt,
    via: 'portal',
    progress: { ...structuredClone(progress), delves: visit.delves },
    inventory,
    events: [...visit.events],
    effects: [],
  });
}
