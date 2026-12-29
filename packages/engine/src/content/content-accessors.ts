import {
  EHexobjectGroup,
  type TBackOutcome,
  type THexobjectPrototype,
  type TokenFace,
} from '../abstraction/hexobject-abstraction';
import { EHexActionType } from '../enums/hex-action-type';
import type { THexobjectKey } from '../registry/hexobjects-registry';
import { assertNever } from '../utils/assert-never';
import { BACK_POOLS } from './back-pools.content';
import { CONTENT } from './content-map';
import { DEFAULT_ITEM_TOKEN_TYPE } from './token-type-rules';
import type {
  IHexobjectMeta,
  ObjectTag,
  TBackPool,
  TContentDefinition,
  TPoolOutcome,
} from './content-schema';

const INITIAL_FACE: TokenFace = 'FRONT';

export function getPrototype(key: THexobjectKey): THexobjectPrototype {
  const content = CONTENT[key];
  if (!content) throw new Error(`Unknown Hexobject key: [ ${key} ]`);

  const base = {
    hexobjectKey: content.hexobjectKey,
    isInteractable: content.isInteractable,
    collision: content.collision,
    spritePath: content.spritePath,
    description: content.description,
    alwaysVisible: content.alwaysVisible,
    tileBackground: content.tileBackground,
    ...(content.twoSided ? { twoSided: { activeFace: INITIAL_FACE } } : {}),
  };

  switch (content.groupType) {
    case EHexobjectGroup.RESOURCE:
      return { ...base, groupType: content.groupType };
    case EHexobjectGroup.LOOT:
      return { ...base, groupType: content.groupType, loot: content.loot };
    case EHexobjectGroup.CREATURE:
      return { ...base, groupType: content.groupType, creature: content.creature };
    case EHexobjectGroup.HERO:
      return { ...base, groupType: content.groupType };
    case EHexobjectGroup.TOOL:
      return {
        ...base,
        groupType: content.groupType,
        tool: { ...content.tool, tokenType: content.tool.tokenType ?? DEFAULT_ITEM_TOKEN_TYPE },
      };
    case EHexobjectGroup.CONSTRUCTION:
      return { ...base, groupType: content.groupType, construction: content.construction };
    case EHexobjectGroup.EQUIPMENT:
      return {
        ...base,
        groupType: content.groupType,
        equipment: {
          ...content.equipment,
          tokenType: content.equipment.tokenType ?? DEFAULT_ITEM_TOKEN_TYPE,
        },
        weapon: content.weapon,
      };
    default:
      return assertNever(content, 'Unhandled content.groupType in getPrototype');
  }
}

function deriveMetaTraits(content: TContentDefinition): IHexobjectMeta['traits'] {
  switch (content.groupType) {
    case EHexobjectGroup.LOOT:
      return content.loot.traits;
    case EHexobjectGroup.TOOL:
      return { weightKG: content.tool.traits.weightKG };
    case EHexobjectGroup.EQUIPMENT:
      return content.equipment.traits ? { weightKG: content.equipment.traits.weightKG } : undefined;
    case EHexobjectGroup.RESOURCE:
    case EHexobjectGroup.CREATURE:
    case EHexobjectGroup.HERO:
    case EHexobjectGroup.CONSTRUCTION:
      return undefined;
    default:
      return assertNever(content, 'Unhandled content.groupType in deriveMetaTraits');
  }
}

export function getMeta(key: THexobjectKey): IHexobjectMeta {
  const content = CONTENT[key];
  if (!content) throw new Error(`Unknown Hexobject key: [ ${key} ]`);

  return {
    key: content.hexobjectKey,
    title: content.title,
    subtitle: content.subtitle,
    actions: content.actions,
    traits: deriveMetaTraits(content),
    enter: content.enter,
    heal: content.heal,
  };
}

export function usePriceOf(key: THexobjectKey): number | null {
  const content = CONTENT[key];
  if (!content) throw new Error(`Unknown Hexobject key: [ ${key} ]`);
  if (content.groupType === EHexobjectGroup.LOOT && content.loot.usePrice !== undefined) {
    return content.loot.usePrice;
  }
  return content.actions?.[EHexActionType.USE]?.willCost ?? null;
}

export function coinPriceOf(key: THexobjectKey): number | null {
  const content = CONTENT[key];
  if (!content) throw new Error(`Unknown Hexobject key: [ ${key} ]`);
  return content.coinPrice ?? null;
}

export function stackLimitOf(key: THexobjectKey): number {
  return CONTENT[key]?.stack?.max ?? 1;
}

type BackDeclaration = NonNullable<TContentDefinition['twoSided']>['back'];

export function backOf(key: THexobjectKey): BackDeclaration | null {
  return CONTENT[key]?.twoSided?.back ?? null;
}

export function backPoolOf(poolId: string): TBackPool {
  if (!Object.hasOwn(BACK_POOLS, poolId)) throw new Error(`BACK_UNKNOWN_POOL: ${poolId}`);
  return BACK_POOLS[poolId];
}

export function backOutcomeOf(drawn: TPoolOutcome): TBackOutcome {
  return drawn.type === 'TOKEN' ? { type: 'TOKEN', hexobjectKey: drawn.hexobjectKey } : drawn;
}

export function possibleOutcomesOf(key: THexobjectKey): readonly TBackOutcome[] {
  const back = backOf(key);
  if (!back) return [];
  if (back.type === 'TOKEN') return [back];
  return backPoolOf(back.poolId).entries.map(({ outcome }) => backOutcomeOf(outcome));
}

export function getTags(key: THexobjectKey): readonly ObjectTag[] {
  return CONTENT[key]?.tags ?? [];
}

export function objectKeysWithTag(tag: ObjectTag): THexobjectKey[] {
  return (Object.keys(CONTENT) as THexobjectKey[])
    .filter((key) => getTags(key).includes(tag))
    .sort();
}
