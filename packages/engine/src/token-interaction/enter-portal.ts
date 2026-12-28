import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type HexMapModel from '../map/models/hex-map-model';
import type { HexTileModel } from '../map/models/hex-tile-model';
import { tileTransitionContract, transitionNamedBoard } from '../map/transition-contract-of';
import type { LocationKey } from '../registry/world-map-registry';
import { freeCellNear } from '../world/cell-entry';
import { arrivalStream, changeBoard, refuse } from '../world/change-board';
import { transitionCrossingRefusal, type AllowedTransition } from '../world/resolve-transition';
import { boardCellsWithTokens } from '../world/token-commands';
import type { TravelOutcome, TravelRun } from '../world/travel-types';

function portalBackOn(map: HexMapModel, to: LocationKey): IHexCoordinates | null {
  const portal = map.cells.find((cell) => {
    const contract = tileTransitionContract(map, cell);
    return !!contract && transitionNamedBoard(contract) === to;
  });
  return portal ? portal.coordinates : null;
}

export function enterPortal(
  run: TravelRun,
  heroAt: IHexCoordinates,
  _portal: HexTileModel,
  { contract, source }: AllowedTransition,
): TravelOutcome {
  const { locationKey } = run.world;
  if (source.kind !== 'BOARD') return refuse('DUNGEON_CLOSED');
  const to = source.board;
  const forbidden = transitionCrossingRefusal(contract, locationKey, to);
  if (forbidden) return refuse(forbidden);
  const destination = run.loadStored(to) ?? run.create(to);
  const portalBack = portalBackOn(destination.map, locationKey);
  if (!portalBack) return refuse('NO_PORTAL_BACK');
  const arrival = freeCellNear(
    boardCellsWithTokens(destination.map),
    portalBack,
    arrivalStream(destination, run.progress),
  );
  if (!arrival) return refuse('NO_ARRIVAL');
  return changeBoard(run, {
    to,
    destination,
    arrival,
    leftAt: heroAt,
    via: 'portal',
    progress: structuredClone(run.progress),
    inventory: run.inventory,
    events: [],
    effects: [],
  });
}
