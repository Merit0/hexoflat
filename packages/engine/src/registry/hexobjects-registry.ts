export const HEXOBJECT_KEYS = {
  TREE: 'tree',
  KNOWLEDGE_BOOK: 'knowledge-book',
  COINS: 'coins',
  WOODEN_LOG: 'wooden-log',
  STONE: 'stone',
  DIAMOND: 'diamond',
  BOULDER: 'boulder',
  MOUNTAIN: 'mountain',
  SKELETOR: 'skeletor',
  LONE_SKELETON: 'lone-skeleton',
  SKELETON_PACK: 'skeleton-pack',
  BONE_COURT: 'bone-court',
  AXE: 'axe',
  HAND: 'hand',
  PICKAXE: 'pickaxe',
  SWORD: 'sword',
  SHIELD: 'shield',
  CAMPING_ENTRANCE: 'camping-entrance',
  CAVE_ENTRANCE: 'cave-entrance',
  CAVE_EXIT: 'cave-exit',
  DELVE_DESCENT: 'delve-descent',
  DELVE_KEY: 'delve-key',
  DELVE_EXIT_PORTAL: 'delve-exit-portal',
  HOMELAND_GATE: 'homeland-gate',
  HEALTH_BOTTLE: 'health-bottle',
  ENERGY_BOTTLE: 'energy-bottle',
  MANA_BOTTLE: 'mana-bottle',
  FIREPLACE: 'fireplace',
  WOOD_AND_LEAVES: 'wood-and-leaves',
  GRAVE: 'grave',
  CHEST: 'chest',
  CHEST_OPEN: 'chest-open',
  STASH_CHEST: 'stash-chest',
  TRADER_STALL: 'trader-stall',
  QUEST_BOARD: 'quest-board',
  TREASURE_MAP: 'treasure-map',
  HERO_PORTAL_ENDPOINT: 'hero-portal-endpoint',
  HERO_PORTAL: 'hero-portal',
  HEAVEN_PORTAL: 'heaven-portal',
  HERO: 'hero',
} as const;

export const HEXOBJECT_KEY_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export type TCodeHexobjectKey = (typeof HEXOBJECT_KEYS)[keyof typeof HEXOBJECT_KEYS];

export type TContentHexobjectKey = string & { readonly __brand: 'HexobjectKey' };

export type THexobjectKey = TCodeHexobjectKey | TContentHexobjectKey;
