import type { TransitionTargetSource } from '../content/transition-contract';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type { HexTileModel } from '../map/models/hex-tile-model';
import { objectActionDestination } from '../map/object-transition';
import { EHexActionType } from '../enums/hex-action-type';
import { enterHeroPortal } from '../hero-portal/interaction';
import { assertNever } from '../utils/assert-never';
import { refuse } from '../world/change-board';
import { resolveTransition, type AllowedTransition } from '../world/resolve-transition';
import { tokenOnBoard } from '../world/token-commands';
import type { TravelOutcome, TravelRun } from '../world/travel-types';
import { enterDelve } from './enter-delve';
import { enterPortal } from './enter-portal';
import { withEntryPaid } from './entry-price';
import { entryRefusal } from './entry-requirements';
import { leaveDelve } from './leave-delve';

type EnterEffect = (
  run: TravelRun,
  heroAt: IHexCoordinates,
  target: HexTileModel,
  transition: AllowedTransition,
) => TravelOutcome;

const dungeonClosed: EnterEffect = () => refuse('DUNGEON_CLOSED');

const ENTER_EFFECTS: Readonly<Record<TransitionTargetSource, EnterEffect>> = {
  BOARD: enterPortal,
  DELVE: enterDelve,
  LEVEL_UP: leaveDelve,
  LEVEL_DOWN: dungeonClosed,
  VISIT_EXIT: dungeonClosed,
};

export function enterTarget(
  run: TravelRun,
  heroAt: IHexCoordinates,
  { id, cell }: { readonly id: string; readonly cell: HexTileModel },
): TravelOutcome {
  const { locationKey, map } = run.world;
  const token = tokenOnBoard(map, id);
  const destination = objectActionDestination(token, EHexActionType.ENTER);
  if (!destination) return refuse('NOT_A_GATE');
  const paying = (enter: (paidRun: TravelRun) => TravelOutcome) => {
    const refusal = entryRefusal(run, token);
    return refusal ? refuse(refusal) : withEntryPaid(run, token, cell.coordinates, enter);
  };
  switch (destination.type) {
    case 'HERO_PORTAL':
      return paying((paidRun) => enterHeroPortal(paidRun, heroAt, id));
    case 'WORLD': {
      const { delves } = run.progress;
      const transition = resolveTransition(map, cell, { locationKey, mapId: map.id, delves });
      if (!transition.ok) return refuse(transition.code);
      const enter = ENTER_EFFECTS[transition.contract.to.source];
      return paying((paidRun) => enter(paidRun, heroAt, cell, transition));
    }
    case 'QUEST':
    case 'BATTLE':
      return refuse('NOT_A_GATE');
    default:
      return assertNever(destination);
  }
}
