import { EDimension } from '../../dimensions/dimensions';
import type { DelveProfile } from './delve-profile-schema';

const SILESIA_CAVE = {
  version: 3,
  dimension: EDimension.UNDERWORLD,
  entryRecipe: 'delve-entry',
  caveRecipe: 'delve-cave',
  bossRecipe: 'cave-boss',
  squadSpacing: 3,
  squads: [
    { squad: 'skeleton-pack', spot: 'deep', bossSpot: 'treasure', minSteps: 3, guardsChest: true },
    { squad: 'lone-skeleton', spot: 'dead-end', minSteps: 3 },
  ],
  boss: { squad: 'bone-court' },
  chestChance: '1/2',
  guardedChestChance: '1/3',
  cooldownDays: 1,
  allowForeign: [],
} satisfies Partial<DelveProfile>;

export const SILESIA_DELVES: readonly DelveProfile[] = [
  {
    ...SILESIA_CAVE,
    id: 'silesia-cave-north',
    tier: 1,
    entryPuzzle: {
      kind: 'secret-path',
      failureEnemy: 'lone-skeleton',
      hintSteps: 3,
      rulePool: [{ kind: 'arith', weight: 1, params: { start: 1, step: 1 } }],
    },
    caveLevels: [0, 1],
    recommendedCapacity: 110,
    willTarget: [25, 95],
  },
  {
    ...SILESIA_CAVE,
    id: 'silesia-cave-west',
    tier: 2,
    entryPuzzle: {
      kind: 'secret-path',
      failureEnemy: 'lone-skeleton',
      hintSteps: 3,
      rulePool: [
        { kind: 'arith', weight: 1, params: { start: { min: 1, max: 30 }, step: [2, 3, 4, 5] } },
      ],
    },
    caveLevels: [1, 2],
    recommendedCapacity: 130,
    willTarget: [45, 115],
  },
  {
    ...SILESIA_CAVE,
    id: 'silesia-cave-south',
    tier: 3,
    entryPuzzle: {
      kind: 'secret-path',
      failureEnemy: 'lone-skeleton',
      hintSteps: 4,
      rulePool: [
        {
          kind: 'growingStep',
          weight: 1,
          params: { start: { min: 1, max: 15 }, step0: [1, 2, 3], inc: [1, 2] },
        },
      ],
    },
    caveLevels: [2, 3],
    recommendedCapacity: 160,
    willTarget: [60, 150],
  },
];
