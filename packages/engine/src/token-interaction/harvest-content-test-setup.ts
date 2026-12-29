import type { THexobjectKey } from '../registry/hexobjects-registry';
import { contentWithPools, kindsWithPools } from '../world/back-pool-test-setup';

export const PINE = 'test-pine' as THexobjectKey;
export const HOLLOW_TREE = 'test-hollow-tree' as THexobjectKey;
export const CAVE_ROCK = 'test-cave-rock' as THexobjectKey;
export const PLAIN_ROCK = 'test-plain-rock' as THexobjectKey;
const HARVEST_KINDS = [PINE, HOLLOW_TREE, CAVE_ROCK, PLAIN_ROCK] as const;

const pool = (poolId: string) => ({ back: { type: 'POOL', poolId } });

export function contentWithHarvest<T extends Parameters<typeof contentWithPools>[0]>(
  original: T,
): T {
  const content = contentWithPools(original);
  const { tree, rock } = original;
  const stack = { max: 5 };
  return {
    ...content,
    [PINE]: { ...tree, hexobjectKey: PINE, twoSided: pool('coins-only') },
    [HOLLOW_TREE]: { ...tree, hexobjectKey: HOLLOW_TREE, twoSided: pool('nothing') },
    [CAVE_ROCK]: { ...rock, stack, hexobjectKey: CAVE_ROCK, twoSided: pool('caves') },
    [PLAIN_ROCK]: { ...rock, stack, hexobjectKey: PLAIN_ROCK, twoSided: undefined },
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
