import { EDimension } from '../../dimensions/dimensions';
import type { DelveProfile } from './delve-profile-schema';

const SILESIA_CAVE = {
  version: 1,
  dimension: EDimension.UNDERWORLD,
  kind: 'dungeon',
  caveLevels: [0, 1],
  caveRecipe: 'cave',
  squads: ['lone-skeleton', 'skeleton-pack'],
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
    recommendedCapacity: 100,
    willTarget: [100, 160],
  },
  {
    ...SILESIA_CAVE,
    id: 'silesia-cave-west',
    tier: 2,
    entryQuests: ['seeker-2'],
    recommendedCapacity: 200,
    willTarget: [200, 300],
  },
  {
    ...SILESIA_CAVE,
    id: 'silesia-cave-south',
    tier: 3,
    entryQuests: ['seeker-3'],
    recommendedCapacity: 300,
    willTarget: [300, 450],
  },
];
