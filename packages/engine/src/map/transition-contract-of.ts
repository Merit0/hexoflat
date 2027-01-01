import { EHexobjectGroup, type THexobject } from '../abstraction/hexobject-abstraction';
import { withTransitionOverrides, type TransitionContract } from '../content/transition-contract';
import { EHexActionType } from '../enums/hex-action-type';
import { DELVE_LOCATION } from '../registry/location-key';
import { assertNever } from '../utils/assert-never';
import { objectActionDestination } from './object-transition';
import type HexMapModel from './models/hex-map-model';
import type { HexTileModel } from './models/hex-tile-model';
import { behaviorOn } from '../world/token-commands';

export function transitionContractOf(
  object: THexobject | null | undefined,
): TransitionContract | null {
  const destination = objectActionDestination(object, EHexActionType.ENTER);
  if (destination?.type !== 'WORLD' || !destination.transition) return null;
  const placed = object?.groupType === EHexobjectGroup.CONSTRUCTION ? object.construction : {};
  return withTransitionOverrides(destination.transition, placed);
}

export function tileTransitionContract(
  map: HexMapModel,
  tile: HexTileModel,
): TransitionContract | null {
  return transitionContractOf(behaviorOn(map, tile));
}

export function transitionNamedBoard({ to }: TransitionContract): string | null {
  switch (to.source) {
    case 'BOARD':
      return to.board;
    case 'DELVE':
    case 'LEVEL_DOWN':
      return DELVE_LOCATION;
    case 'LEVEL_UP':
      return to.orphanBoard;
    case 'VISIT_EXIT':
      return null;
    default:
      return assertNever(to);
  }
}
