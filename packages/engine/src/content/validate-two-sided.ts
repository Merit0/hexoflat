import { EHexCollision, EHexobjectGroup } from '../abstraction/hexobject-abstraction';
import { availableInDimension } from '../dimensions/availability';
import { EDimension } from '../dimensions/dimensions';
import { EHexActionType } from '../enums/hex-action-type';
import { TOKEN_ACTIONS, type TokenAction } from '../enums/hex-action-type';
import { assertNever } from '../utils/assert-never';
import { ENABLED_TOKEN_KINDS } from '../world/enabled-token-kinds';
import { isCollectible } from './collectible';
import { CONTENT, type TContentCatalogue } from './content-map';
import type { TContentDefinition } from './content-schema';

export type BackFaceFailureCode =
  | 'BACK_UNKNOWN_KIND'
  | 'BACK_IS_ITSELF'
  | 'BACK_IS_TWO_SIDED'
  | 'BACK_HAS_NO_ACTION'
  | 'BACK_ACTION_UNSUPPORTED'
  | 'BACK_DISABLED'
  | 'BACK_FOREIGN_DIMENSION'
  | 'BACK_BLOCKS_OPEN_FRONT';

function canPlay(kind: TContentDefinition, action: TokenAction): boolean {
  const { groupType, actions, enter } = kind;
  switch (action) {
    case EHexActionType.ENTER:
      return (
        groupType === EHexobjectGroup.CONSTRUCTION &&
        (actions?.[action]?.destination ?? enter)?.type === 'WORLD'
      );
    case EHexActionType.TAKE:
      return isCollectible(kind);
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

function backFaceCodes(
  front: TContentDefinition,
  content: TContentCatalogue,
  enabled: ReadonlySet<string>,
): BackFaceFailureCode[] {
  if (!front.twoSided) return [];
  const backKind = front.twoSided.back.hexobjectKey;
  if (!Object.hasOwn(content, backKind)) return ['BACK_UNKNOWN_KIND'];
  if (backKind === front.hexobjectKey) return ['BACK_IS_ITSELF'];
  const back = content[backKind];
  if (back.twoSided) return ['BACK_IS_TWO_SIDED'];
  const offered = TOKEN_ACTIONS.filter((action) => back.actions?.[action]);
  const rules: readonly (readonly [BackFaceFailureCode, boolean])[] = [
    ['BACK_HAS_NO_ACTION', offered.length === 0],
    ['BACK_ACTION_UNSUPPORTED', offered.some((action) => !canPlay(back, action))],
    ['BACK_DISABLED', enabled.has(front.hexobjectKey) && !enabled.has(backKind)],
    ['BACK_FOREIGN_DIMENSION', leavesItsDimensions(back, front)],
    ['BACK_BLOCKS_OPEN_FRONT', blocksActors(back) && !blocksActors(front)],
  ];
  return rules.flatMap(([code, broken]) => (broken ? [code] : []));
}

export function backFaceFailures(
  content: TContentCatalogue = CONTENT,
  enabled: ReadonlySet<string> = ENABLED_TOKEN_KINDS,
): string[] {
  return Object.values(content).flatMap((front) =>
    backFaceCodes(front, content, enabled).map((code) => {
      const back = front.twoSided!.back.hexobjectKey;
      return `${code}: [${front.hexobjectKey}] cannot show "${back}" on its back`;
    }),
  );
}
