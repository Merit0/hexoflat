import { EDimension } from '../../dimensions/dimensions';
import type { DelveProfile } from './delve-profile-schema';

const SILESIA_CAVE = {
  version: 4,
  dimension: EDimension.UNDERWORLD,
  entryRecipe: 'delve-small-cave',
  caveRecipe: 'delve-cave',
  bossRecipe: 'cave-boss',
  boundary: { hexobjectKey: 'boulder', instances: 5 },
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
    caveLevels: [0, 1],
    recommendedCapacity: 110,
    willTarget: [25, 95],
  },
  {
    ...SILESIA_CAVE,
    id: 'silesia-cave-west',
    tier: 2,
    caveLevels: [1, 2],
    recommendedCapacity: 130,
    willTarget: [45, 115],
  },
  {
    ...SILESIA_CAVE,
    id: 'silesia-cave-south',
    tier: 3,
    caveLevels: [2, 3],
    recommendedCapacity: 160,
    willTarget: [60, 150],
  },
];
