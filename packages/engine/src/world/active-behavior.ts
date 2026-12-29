import { EHexobjectGroup, type THexobject } from '../abstraction/hexobject-abstraction';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { assignedOutcomeOf } from './back-outcome';

export function activeBehaviorOf(token: THexobject): THexobject | null {
  const { id, twoSided } = token;
  if (twoSided?.activeFace !== 'BACK') return token;
  const outcome = assignedOutcomeOf(token);
  if (outcome?.type !== 'TOKEN') return null;
  const back = HexObjectFactory.create(id, outcome.hexobjectKey);
  if (back.groupType !== EHexobjectGroup.CONSTRUCTION || !twoSided.back) return back;
  return { ...back, construction: { ...back.construction, ...twoSided.back.construction } };
}
