export type OverlayType =
  | 'hero-dressing-room'
  | 'chest-inventory'
  | 'shop'
  | 'mapInfo'
  | 'dialogue'
  | 'grave-inventory'
  | 'dungeon-preview'
  | 'settings';

export type OverlayPayloads = {
  'hero-dressing-room': { tab?: 'body' | 'armor' | 'weapon' } | undefined;
  'chest-inventory': { chestId: string };
  shop: { shopId: string };
  mapInfo: { tileKey: string };
  dialogue: { npcId: string; text?: string };
  'grave-inventory': { graveId: string };
  'dungeon-preview': { dungeonKey: string };
  settings: undefined;
};
