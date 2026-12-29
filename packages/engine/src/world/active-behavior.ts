import { EHexobjectGroup, type THexobject } from '../abstraction/hexobject-abstraction';
import { backKindOf } from '../content/content-accessors';
import { HexObjectFactory } from '../factory/hex-object-factory';

export function activeBehaviorOf(token: THexobject): THexobject {
  const { id, hexobjectKey, twoSided } = token;
  const backKind = twoSided?.activeFace === 'BACK' ? backKindOf(hexobjectKey) : null;
  if (!backKind) return token;
  const back = HexObjectFactory.create(id, backKind);
  if (back.groupType !== EHexobjectGroup.CONSTRUCTION || !twoSided?.back) return back;
  return { ...back, construction: { ...back.construction, ...twoSided.back.construction } };
}
