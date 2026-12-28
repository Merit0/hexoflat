import { getPrototype } from '@hexoflat/engine';
import { contentKey } from '@hexoflat/engine/content/content-keys';
import { CONTENT } from '@hexoflat/engine/content/content-map';
import type { TContentDefinition } from '@hexoflat/engine/content/content-schema';
import type { TLightName } from '@hexoflat/engine/content/token-type-rules';
import type { THexobjectKey } from '@hexoflat/engine/registry/hexobjects-registry';
import {
  TOKEN_ACTIONS,
  type TokenAction,
} from '@hexoflat/engine/token-interaction/analyse-interaction';
import { tokenTypeTextKey } from '@hexoflat/engine/tokens/factory/description-builder';
import type { TIconName } from '@/components/gui/icons/item-icons';
import { getObjectLightName, getObjectTokenType, LIGHT_NAME_COLOR } from '@/render/light';
import { tokenLookOf } from './token-card-look';

export interface TokenCardTexts {
  readonly t: (key: string, params?: Record<string, unknown>) => string;
  readonly te: (key: string) => boolean;
}

export interface TokenCardAction {
  readonly id: TokenAction;
  readonly label: string;
  readonly will: number;
}

interface TokenCardSeal {
  readonly sealed: boolean;
  readonly locked: boolean;
  readonly broken: boolean;
  readonly empty: boolean;
}

interface TokenCardStat {
  readonly id: 'amount' | 'weight';
  readonly label: string;
  readonly value: string;
}

export interface TokenCard extends TokenCardSeal {
  readonly key: THexobjectKey;
  readonly title: string;
  readonly kind: string;
  readonly subtitle: string | null;
  readonly description: string | null;
  readonly note: string | null;
  readonly icon: TIconName | null;
  readonly accent: string;
  readonly tokenType: {
    readonly label: string;
    readonly color: string;
    readonly tone: TLightName;
  } | null;
  readonly supply: { readonly label: string; readonly value: number; readonly max: number } | null;
  readonly stats: readonly TokenCardStat[];
  readonly actions: readonly TokenCardAction[];
}

const contentText = ({ t, te }: TokenCardTexts, raw: string) => (te(raw) ? t(raw) : raw);

function headingOf(content: TContentDefinition, texts: TokenCardTexts) {
  if ('tool' in content || 'equipment' in content) return { kind: '', subtitle: null };
  const group = `itemTooltip.group.${content.groupType}`;
  return {
    kind: texts.te(group) ? texts.t(group) : '',
    subtitle: content.subtitle ? contentText(texts, content.subtitle) : null,
  };
}

function tokenTypeOf(key: THexobjectKey, { t }: TokenCardTexts): TokenCard['tokenType'] {
  const prototype = getPrototype(key);
  const tokenType = getObjectTokenType(prototype);
  const tone = getObjectLightName(prototype);
  if (!tokenType || !tone) return null;
  return { label: t(tokenTypeTextKey(tokenType.kind)), color: LIGHT_NAME_COLOR[tone], tone };
}

function supplyOf(content: TContentDefinition, { t }: TokenCardTexts): TokenCard['supply'] {
  if (!('resource' in content) || content.resource.maxAmount <= 1) return null;
  const { amount, maxAmount: max } = content.resource;
  return { label: t('hexInfo.stats.amount'), value: amount ?? max, max };
}

function sealOf(content: TContentDefinition): TokenCardSeal {
  if (!('construction' in content)) {
    return { sealed: false, locked: false, broken: false, empty: false };
  }
  const { construction, isInteractable } = content;
  return {
    sealed: true,
    locked: !!construction.isLocked,
    broken: !!isInteractable && construction.integrity <= 0,
    empty: !!construction.chestType && !isInteractable,
  };
}

function noteOf(content: TContentDefinition, { t }: TokenCardTexts): string | null {
  const holdsLoot = 'construction' in content && !!content.construction.lootTableId;
  return holdsLoot ? t('hexInfo.hints.chestLoot') : null;
}

function statsOf(content: TContentDefinition, { t }: TokenCardTexts): TokenCardStat[] {
  if (!('loot' in content)) return [];
  const { amount = 1, traits } = content.loot;
  const weight: TokenCardStat = {
    id: 'weight',
    label: t('hexInfo.stats.weight'),
    value: `${traits.weightKG} ${t('hexInfo.kg')}`,
  };
  if (amount <= 1) return [weight];
  return [{ id: 'amount', label: t('hexInfo.stats.amount'), value: String(amount) }, weight];
}

function actionsOf({ actions }: TContentDefinition, texts: TokenCardTexts): TokenCardAction[] {
  return TOKEN_ACTIONS.flatMap((id) => {
    const action = actions?.[id];
    if (!action) return [];
    return [{ id, label: contentText(texts, action.label), will: action.willCost ?? 0 }];
  });
}

export function tokenCardOf(kind: string, texts: TokenCardTexts): TokenCard {
  const key = contentKey(kind);
  const content = CONTENT[key];
  const { icon, accent } = tokenLookOf(key, content.groupType);
  const tokenType = tokenTypeOf(key, texts);
  return {
    key,
    ...headingOf(content, texts),
    title: contentText(texts, content.title),
    description: content.description ? contentText(texts, content.description) : null,
    note: noteOf(content, texts),
    icon,
    accent: tokenType?.color ?? accent,
    tokenType,
    supply: supplyOf(content, texts),
    ...sealOf(content),
    stats: statsOf(content, texts),
    actions: actionsOf(content, texts),
  };
}
