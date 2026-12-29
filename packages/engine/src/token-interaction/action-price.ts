import type { THexobject } from '../abstraction/hexobject-abstraction';
import type { DomainEvent } from '../commands/types';
import { actionWillCost, spendWill, type WillSpendReason } from '../knowledge/will';
import { refuse } from '../world/change-board';
import type { TravelRefusal } from '../world/travel-types';
import type { WorldRun } from '../world/world-commands';
import type { TokenAction } from '../enums/hex-action-type';

interface ActionCharge {
  readonly token: THexobject;
  readonly action: TokenAction;
  readonly reason: WillSpendReason;
  readonly ref: string;
}

type Done = { readonly ok: true; readonly events: DomainEvent[] };

export function withActionPaid<R extends WorldRun, D extends Done>(
  run: R,
  { token, action, reason, ref }: ActionCharge,
  act: (paidRun: R) => D | TravelRefusal,
): D | TravelRefusal {
  const price = actionWillCost(token, action);
  if (price <= 0) return act(run);
  const progress = structuredClone(run.progress);
  const paid = spendWill(progress.knowledge, price, reason, ref);
  if (!paid.ok) return refuse('INSUFFICIENT_WILL', paid.events);
  progress.knowledge.revision += 1;
  const outcome = act({ ...run, progress });
  return outcome.ok ? { ...outcome, events: [...paid.events, ...outcome.events] } : outcome;
}
