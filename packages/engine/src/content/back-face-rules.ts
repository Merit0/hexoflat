import { EHexCollision, EHexobjectGroup } from '../abstraction/hexobject-abstraction';
import { availableInDimension } from '../dimensions/availability';
import { EDimension } from '../dimensions/dimensions';
import { EHexActionType, HAND_ACTIONS, type HandAction } from '../enums/hex-action-type';
import type { THexobjectKey } from '../registry/hexobjects-registry';
import { assertNever } from '../utils/assert-never';
import { isCollectible } from './collectible';
import type { TContentCatalogue } from './content-map';
import type { TContentDefinition } from './content-schema';

export type BackKindFailureCode =
  | 'BACK_UNKNOWN_KIND'
  | 'BACK_IS_ITSELF'
  | 'BACK_IS_TWO_SIDED'
  | 'BACK_HAS_NO_ACTION'
  | 'BACK_ACTION_UNSUPPORTED'
  | 'BACK_FOREIGN_DIMENSION'
  | 'BACK_BLOCKS_OPEN_FRONT';

function supportsAction(kind: TContentDefinition, action: HandAction): boolean {
  const { groupType, actions, enter } = kind;
  switch (action) {
    case EHexActionType.ENTER:
      return (
        groupType === EHexobjectGroup.CONSTRUCTION &&
        (actions?.[action]?.destination ?? enter)?.type === 'WORLD'
      );
    case EHexActionType.TAKE:
      return isCollectible(kind);
    case EHexActionType.OPEN:
      return false;
    default:
      return assertNever(action);
  }
}

function blocksActors({ collision, actorStands }: TContentDefinition): boolean {
  return collision === EHexCollision.SOLID || actorStands === false;
}

function leavesItsDimensions(back: TContentDefinition, front: TContentDefinition): boolean {
  return Object.values(EDimension).some(
    (dimension) => availableInDimension(front, dimension) && !availableInDimension(back, dimension),
  );
}

export function backKindFailures(
  front: TContentDefinition,
  backKind: THexobjectKey,
  content: TContentCatalogue,
): BackKindFailureCode[] {
  if (!Object.hasOwn(content, backKind)) return ['BACK_UNKNOWN_KIND'];
  if (backKind === front.hexobjectKey) return ['BACK_IS_ITSELF'];
  const back = content[backKind];
  if (back.twoSided) return ['BACK_IS_TWO_SIDED'];
  const offered = HAND_ACTIONS.filter((action) => back.actions?.[action]);
  const rules: readonly (readonly [BackKindFailureCode, boolean])[] = [
    ['BACK_HAS_NO_ACTION', offered.length === 0],
    ['BACK_ACTION_UNSUPPORTED', offered.some((action) => !supportsAction(back, action))],
    ['BACK_FOREIGN_DIMENSION', leavesItsDimensions(back, front)],
    ['BACK_BLOCKS_OPEN_FRONT', blocksActors(back) && !blocksActors(front)],
  ];
  return rules.flatMap(([code, broken]) => (broken ? [code] : []));
}
