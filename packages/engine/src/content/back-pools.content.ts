import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { deepFreeze } from '../utils/freeze/deep-freeze';
import type { TBackPool } from './content-schema';

export type TBackPools = Readonly<Record<string, TBackPool>>;

export const BACK_POOLS: TBackPools = deepFreeze({
  tree: {
    entries: [{ weight: 100, outcome: { type: 'TOKEN', hexobjectKey: HEXOBJECT_KEYS.WOODEN_LOG } }],
  },
  boulder: {
    entries: [
      { weight: 75, outcome: { type: 'TOKEN', hexobjectKey: HEXOBJECT_KEYS.STONE } },
      { weight: 20, outcome: { type: 'TOKEN', hexobjectKey: HEXOBJECT_KEYS.DIAMOND } },
      {
        weight: 5,
        outcome: {
          type: 'TOKEN',
          hexobjectKey: HEXOBJECT_KEYS.CAVE_ENTRANCE,
          initialState: { construction: { delveProfileId: 'silesia-cave-north' } },
          lifecycle: { consumeOn: 'SUCCESSFUL_RETURN' },
        },
      },
    ],
  },
});
