import {
  SKELETON_ARCHER_TABLE_ID,
  SKELETON_KING_TABLE_ID,
  SKELETON_WARRIOR_TABLE_ID,
} from './loot-tables.content';

export interface SquadMember {
  visionRange: number;
  lootTableId: string;
}

export const SQUAD_MEMBERS: Readonly<Record<string, SquadMember>> = {
  'skeleton-warrior': { visionRange: 2, lootTableId: SKELETON_WARRIOR_TABLE_ID },
  'skeleton-king': { visionRange: 2, lootTableId: SKELETON_KING_TABLE_ID },
  'skeleton-archer': { visionRange: 2, lootTableId: SKELETON_ARCHER_TABLE_ID },
};
