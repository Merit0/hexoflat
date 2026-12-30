import type { TBackOutcome } from '../abstraction/hexobject-abstraction';
import type { TBackPools } from '../content/back-pools.content';
import type { TPoolOutcome } from '../content/content-schema';
import type { THexobjectKey } from '../registry/hexobjects-registry';
import { CAIRN, contentWithTwoSides, EGG, kindsWithItems } from './two-sided-test-setup';

export const COIN_BOULDER = 'test-coin-boulder' as THexobjectKey;
export const HOLLOW_BOULDER = 'test-hollow-boulder' as THexobjectKey;

export const EMPTY: TBackOutcome = { type: 'EMPTY' };
export const shows = (kind: string): TBackOutcome => ({
  type: 'TOKEN',
  hexobjectKey: kind as THexobjectKey,
});
const entry = (weight: number, outcome: TPoolOutcome) => ({ weight, outcome });
export const caveOf = (delveProfileId: string): TPoolOutcome => ({
  type: 'TOKEN',
  hexobjectKey: 'cave-entrance',
  initialState: { construction: { delveProfileId } },
});
const CAVE = caveOf('silesia-cave-north');

export const TEST_POOLS: TBackPools = {
  rubble: {
    entries: [entry(3, shows('coins')), entry(2, EMPTY), entry(1, shows('sword')), entry(1, CAVE)],
  },
  trinkets: { entries: [entry(1, shows('coins')), entry(1, EMPTY)] },
  caves: { entries: [entry(1, CAVE)] },
  'coins-only': { entries: [entry(5, shows('coins'))] },
  nothing: { entries: [entry(1, EMPTY)] },
};

const pool = (poolId: string) => ({ back: { type: 'POOL', poolId } });

type FixtureSources = Parameters<typeof contentWithTwoSides>[0] & {
  readonly 'health-bottle': object;
};

export function contentWithPools<T extends FixtureSources>(original: T): T {
  const content = contentWithTwoSides(original);
  const sides = content as T & Record<string, object>;
  const boulder = { ...content.boulder, sharedWith: undefined, stack: { max: 5 } };
  return {
    ...content,
    boulder: { ...boulder, twoSided: pool('rubble') },
    tree: { ...content.tree, twoSided: pool('caves') },
    'health-bottle': {
      ...content['health-bottle'],
      actions: { TAKE: { label: 'Take', willCost: 0 } },
    },
    [EGG]: { ...sides[EGG], twoSided: pool('trinkets') },
    [CAIRN]: { ...sides[CAIRN], twoSided: pool('trinkets') },
    [COIN_BOULDER]: { ...boulder, hexobjectKey: COIN_BOULDER, twoSided: pool('coins-only') },
    [HOLLOW_BOULDER]: { ...boulder, hexobjectKey: HOLLOW_BOULDER, twoSided: pool('nothing') },
  };
}

interface EnabledKinds {
  readonly ENABLED_TOKEN_KINDS: ReadonlySet<THexobjectKey>;
  readonly DRAWN_TOKEN_KINDS: ReadonlySet<THexobjectKey>;
}

export function kindsWithPools<T extends EnabledKinds>(original: T): T {
  const kinds = kindsWithItems(original);
  return {
    ...kinds,
    ENABLED_TOKEN_KINDS: new Set([...kinds.ENABLED_TOKEN_KINDS, COIN_BOULDER, HOLLOW_BOULDER]),
    DRAWN_TOKEN_KINDS: new Set([...kinds.DRAWN_TOKEN_KINDS, COIN_BOULDER, HOLLOW_BOULDER]),
  };
}
