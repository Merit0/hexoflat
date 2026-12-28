import type { THexobject } from '../abstraction/hexobject-abstraction';
import { EHexActionType } from '../enums/hex-action-type';
import { actionWillCost, spendWill } from '../knowledge/will';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { delveEntranceId } from '../delves/delve-record';
import { refuse } from '../world/change-board';
import type { TravelOutcome, TravelRun } from '../world/travel-types';

export function withEntryPaid(
  run: TravelRun,
  token: THexobject | null,
  at: IHexCoordinates,
  enter: (paidRun: TravelRun) => TravelOutcome,
): TravelOutcome {
  const price = actionWillCost(token, EHexActionType.ENTER);
  if (price <= 0) return enter(run);
  const progress = structuredClone(run.progress);
  const ref = delveEntranceId(run.world.locationKey, at);
  const paid = spendWill(progress.knowledge, price, 'entry', ref);
  if (!paid.ok) return refuse('INSUFFICIENT_WILL', paid.events);
  progress.knowledge.revision += 1;
  const outcome = enter({ ...run, progress });
  return outcome.ok ? { ...outcome, events: [...paid.events, ...outcome.events] } : outcome;
}
