import { EHexobjectGroup, type THexobject } from '../abstraction/hexobject-abstraction';
import { stackLimitOf } from '../content/content-accessors';
import { actorMayStandOn } from './actor-stand';

export function stacksTogether(a: THexobject, b: THexobject): boolean {
  return (
    a.hexobjectKey === b.hexobjectKey &&
    !a.concealed &&
    !b.concealed &&
    stackLimitOf(a.hexobjectKey) > 1
  );
}

function sharesCell(lower: THexobject, upper: THexobject): boolean {
  if (lower.concealed) return true;
  const lowerIsHero = lower.groupType === EHexobjectGroup.HERO;
  const upperIsHero = upper.groupType === EHexobjectGroup.HERO;
  if (lowerIsHero !== upperIsHero) return actorMayStandOn(lowerIsHero ? upper : lower, 'PLAYER');
  return stacksTogether(lower, upper);
}

export function fitsItsCell(stack: readonly THexobject[], token: THexobject): boolean {
  const own = stack.indexOf(token);
  const sharesWithAll = stack.every((held, index) => {
    if (index === own) return true;
    return index < own ? sharesCell(held, token) : sharesCell(token, held);
  });
  const members = stack.filter((held) => stacksTogether(held, token));
  return sharesWithAll && members.length <= stackLimitOf(token.hexobjectKey);
}

export function topOfStack(cell: readonly THexobject[], token: THexobject): THexobject {
  return cell.findLast((held) => stacksTogether(held, token)) ?? token;
}
