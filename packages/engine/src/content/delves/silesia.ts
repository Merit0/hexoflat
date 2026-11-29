import { EDimension } from '../../dimensions/dimensions';
import type { DelveProfile } from './delve-profile-schema';

const SILESIA_CAVE = {
  version: 3,
  dimension: EDimension.UNDERWORLD,
  kind: 'dungeon',
  entryRecipe: 'delve-entry',
  caveRecipe: 'delve-cave',
  bossRecipe: 'cave-boss',
  squadSpacing: 3,
  squads: [
    { squad: 'skeleton-pack', spot: 'deep', bossSpot: 'treasure', minSteps: 3, guardsChest: true },
    { squad: 'lone-skeleton', spot: 'dead-end', minSteps: 3 },
  ],
  boss: { squad: 'bone-court' },
  transitionQuestChance: '1/12',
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
    entryQuests: ['seeker-1'],
    caveLevels: [0, 1],
    recommendedCapacity: 110,
    willTarget: [55, 115],
  },
  {
    ...SILESIA_CAVE,
    id: 'silesia-cave-west',
    tier: 2,
    entryQuests: ['seeker-2'],
    caveLevels: [1, 2],
    recommendedCapacity: 130,
    willTarget: [75, 150],
  },
  {
    ...SILESIA_CAVE,
    id: 'silesia-cave-south',
    tier: 3,
    entryQuests: ['seeker-3'],
    caveLevels: [2, 3],
    recommendedCapacity: 160,
    willTarget: [100, 180],
  },
];
