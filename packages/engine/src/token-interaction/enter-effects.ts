import type { TransitionTargetSource } from '../content/transition-contract';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { objectActionDestination } from '../map/object-transition';
import { EHexActionType } from '../enums/hex-action-type';
import { delveEntranceId } from '../delves/delve-record';
import { enterHeroPortal } from '../hero-portal/interaction';
import { assertNever } from '../utils/assert-never';
import { refuse } from '../world/change-board';
import { resolveTransition, type AllowedTransition } from '../world/resolve-transition';
import type { GateTarget, TravelOutcome, TravelRun } from '../world/travel-types';
import { withActionPaid } from './action-price';
import { enterDelve } from './enter-delve';
import { enterPortal } from './enter-portal';
import { entryRefusal } from './entry-requirements';
import { leaveDelve } from './leave-delve';

type EnterEffect = (
  run: TravelRun,
  heroAt: IHexCoordinates,
  target: GateTarget,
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
  target: GateTarget,
): TravelOutcome {
  const { locationKey, map } = run.world;
  const { token, cell } = target;
  const destination = objectActionDestination(token, EHexActionType.ENTER);
  if (!destination) return refuse('NOT_A_GATE');
  const paying = (enter: (paidRun: TravelRun) => TravelOutcome) => {
    const refusal = entryRefusal(run, token);
    if (refusal) return refuse(refusal);
    const ref = delveEntranceId(locationKey, cell.coordinates);
    return withActionPaid(
      run,
      { token, action: EHexActionType.ENTER, reason: 'entry', ref },
      enter,
    );
  };
  switch (destination.type) {
    case 'HERO_PORTAL':
      return paying((paidRun) => enterHeroPortal(paidRun, heroAt, token.id));
    case 'WORLD': {
      const { delves } = run.progress;
      const transition = resolveTransition(token, { locationKey, mapId: map.id, delves });
      if (!transition.ok) return refuse(transition.code);
      const enter = ENTER_EFFECTS[transition.contract.to.source];
      return paying((paidRun) => enter(paidRun, heroAt, target, transition));
    }
    case 'QUEST':
    case 'BATTLE':
      return refuse('NOT_A_GATE');
    default:
      return assertNever(destination);
  }
}
