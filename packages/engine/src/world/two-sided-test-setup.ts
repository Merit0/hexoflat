import type { THexobjectKey } from '../registry/hexobjects-registry';

interface FixtureSources {
  readonly tree: object;
  readonly rock: object;
  readonly coins: object;
}

export const EGG = 'test-mystery-egg' as THexobjectKey;
export const PILE = 'test-one-sided-pile' as THexobjectKey;

export function contentWithEgg<T extends FixtureSources>(content: T): T {
  const egg = { ...content.coins, hexobjectKey: EGG, twoSided: true };
  return { ...content, [EGG]: egg };
}

export function contentWithTwoSides<T extends FixtureSources>(content: T): T {
  return {
    ...contentWithEgg(content),
    tree: { ...content.tree, twoSided: true },
    rock: { ...content.rock, twoSided: true },
    [PILE]: { ...content.coins, hexobjectKey: PILE, stack: { max: 3 } },
  };
}
