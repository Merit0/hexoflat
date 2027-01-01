import type { THexobjectKey } from '../registry/hexobjects-registry';
import { contentWithPools, kindsWithPools } from '../world/back-pool-test-setup';

export const PINE = 'test-pine' as THexobjectKey;
export const HOLLOW_TREE = 'test-hollow-tree' as THexobjectKey;
export const CAVE_BOULDER = 'test-cave-boulder' as THexobjectKey;
export const PLAIN_BOULDER = 'test-plain-boulder' as THexobjectKey;
const HARVEST_KINDS = [PINE, HOLLOW_TREE, CAVE_BOULDER, PLAIN_BOULDER] as const;

const pool = (poolId: string) => ({ back: { type: 'POOL', poolId } });

export function contentWithHarvest<T extends Parameters<typeof contentWithPools>[0]>(
  original: T,
): T {
  const content = contentWithPools(original);
  const { tree, boulder } = original;
  const stack = { max: 5 };
  return {
    ...content,
    [PINE]: { ...tree, hexobjectKey: PINE, twoSided: pool('coins-only') },
    [HOLLOW_TREE]: { ...tree, hexobjectKey: HOLLOW_TREE, twoSided: pool('nothing') },
    [CAVE_BOULDER]: { ...boulder, stack, hexobjectKey: CAVE_BOULDER, twoSided: pool('caves') },
    [PLAIN_BOULDER]: { ...boulder, stack, hexobjectKey: PLAIN_BOULDER, twoSided: undefined },
  };
}

export function kindsWithHarvest<T extends Parameters<typeof kindsWithPools>[0]>(original: T): T {
  const kinds = kindsWithPools(original);
  return {
    ...kinds,
    ENABLED_TOKEN_KINDS: new Set([...kinds.ENABLED_TOKEN_KINDS, ...HARVEST_KINDS]),
    DRAWN_TOKEN_KINDS: new Set([...kinds.DRAWN_TOKEN_KINDS, ...HARVEST_KINDS]),
  };
}
