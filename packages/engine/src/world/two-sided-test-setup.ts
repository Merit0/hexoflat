import type { THexobjectKey } from '../registry/hexobjects-registry';

interface FixtureSources {
  readonly tree: object;
  readonly boulder: object;
  readonly coins: object;
  readonly sword: object;
  readonly 'camping-entrance': object;
}

export const EGG = 'test-mystery-egg' as THexobjectKey;
export const PILE = 'test-one-sided-pile' as THexobjectKey;
export const CAIRN = 'test-cairn' as THexobjectKey;
export const FEATHER = 'test-feather' as THexobjectKey;
export const MOSS = 'test-moss' as THexobjectKey;
export const MOSSY_ROCK = 'test-mossy-rock' as THexobjectKey;
export const TWO_WAY_GATE = 'test-two-way-gate' as THexobjectKey;

const back = (hexobjectKey: string) => ({ back: { type: 'TOKEN', hexobjectKey } });
const take = (willCost: number) => ({ TAKE: { label: 'Take', willCost } });

export function contentWithEgg<T extends FixtureSources>(content: T): T {
  const egg = { ...content.coins, hexobjectKey: EGG, twoSided: back('coins') };
  return { ...content, [EGG]: egg };
}

export function contentWithTwoSides<T extends FixtureSources>(content: T): T {
  return {
    ...contentWithEgg(content),
    tree: { ...content.tree, twoSided: back('cave-entrance') },
    boulder: { ...content.boulder, twoSided: back('coins') },
    coins: { ...content.coins, actions: take(1) },
    sword: { ...content.sword, actions: take(0) },
    [PILE]: { ...content.coins, hexobjectKey: PILE, stack: { max: 3 } },
    [FEATHER]: {
      ...content.coins,
      hexobjectKey: FEATHER,
      collision: 'none',
      actorStands: true,
      actions: take(2),
    },
    [CAIRN]: { ...content.boulder, hexobjectKey: CAIRN, twoSided: back(FEATHER) },
    [TWO_WAY_GATE]: {
      ...content['camping-entrance'],
      hexobjectKey: TWO_WAY_GATE,
      actions: { ENTER: { label: 'Enter', willCost: 3 } },
      twoSided: back('cave-entrance'),
    },
  };
}

export function contentWithNonItemBack<T extends FixtureSources>(content: T): T {
  return {
    ...contentWithTwoSides(content),
    [MOSS]: { ...content.boulder, hexobjectKey: MOSS, twoSided: undefined, actions: take(2) },
    [MOSSY_ROCK]: { ...content.boulder, hexobjectKey: MOSSY_ROCK, twoSided: back(MOSS) },
  };
}

export function kindsWithItems<T extends { ENABLED_TOKEN_KINDS: ReadonlySet<THexobjectKey> }>(
  kinds: T,
): T {
  const items: readonly THexobjectKey[] = [
    'coins',
    'sword',
    EGG,
    FEATHER,
    CAIRN,
    MOSS,
    MOSSY_ROCK,
    TWO_WAY_GATE,
  ];
  return { ...kinds, ENABLED_TOKEN_KINDS: new Set([...kinds.ENABLED_TOKEN_KINDS, ...items]) };
}
