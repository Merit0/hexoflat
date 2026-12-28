import { EHexobjectGroup } from '@hexoflat/engine/abstraction/hexobject-abstraction';
import type { THexobjectKey } from '@hexoflat/engine/registry/hexobjects-registry';
import { ITEM_ICON_BY_KEY, type TIconName } from '@/components/gui/icons/item-icons';

interface TokenLook {
  readonly icon: TIconName | null;
  readonly accent: string;
}

const DEFAULT_LOOK: TokenLook = { icon: null, accent: '#d1a35f' };

const LOOK: {
  readonly group: Partial<Record<EHexobjectGroup, TokenLook>>;
  readonly kindIcon: Partial<Record<THexobjectKey, TIconName>>;
} = {
  group: {
    [EHexobjectGroup.RESOURCE]: { icon: 'stack', accent: '#8fc46a' },
    [EHexobjectGroup.CREATURE]: { icon: 'skull', accent: '#e0705c' },
    [EHexobjectGroup.TOOL]: { icon: null, accent: '#79b8dd' },
    [EHexobjectGroup.CONSTRUCTION]: { icon: 'tower', accent: '#d1a35f' },
    [EHexobjectGroup.LOOT]: { icon: null, accent: '#e6c75a' },
    [EHexobjectGroup.EQUIPMENT]: { icon: null, accent: '#b78fe6' },
  },
  kindIcon: { ...ITEM_ICON_BY_KEY, tree: 'wood', mountain: 'rock' },
};

export function tokenLookOf(kind: THexobjectKey, group: EHexobjectGroup): TokenLook {
  const look = LOOK.group[group] ?? DEFAULT_LOOK;
  return { ...look, icon: LOOK.kindIcon[kind] ?? look.icon };
}
