import type { TransitionContract } from '../content/transition-contract';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type { HexTileModel } from '../map/models/hex-tile-model';
import { tileTransitionContract } from '../map/transition-contract-of';
import { refuse } from '../world/change-board';
import type { TravelOutcome, TravelRun } from '../world/travel-types';
import { enterDelve } from './enter-delve';
import { enterPortal } from './enter-portal';
import { leaveDelve } from './leave-delve';

type EnterEffect = (run: TravelRun, heroAt: IHexCoordinates, target: HexTileModel) => TravelOutcome;

const dungeonClosed: EnterEffect = () => refuse('DUNGEON_CLOSED');

const ENTER_EFFECTS: Readonly<Record<TransitionContract['to']['source'], EnterEffect>> = {
  BOARD: enterPortal,
  DELVE: enterDelve,
  LEVEL_UP: leaveDelve,
  LEVEL_DOWN: dungeonClosed,
  VISIT_EXIT: dungeonClosed,
};

export const enterTarget: EnterEffect = (run, heroAt, target) => {
  const contract = tileTransitionContract(run.world.map, target);
  if (!contract) return refuse('NOT_A_GATE');
  return ENTER_EFFECTS[contract.to.source](run, heroAt, target);
};
