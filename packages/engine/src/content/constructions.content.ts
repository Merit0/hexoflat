import { EDimension } from '../dimensions/dimensions';
import { EChestType, EHexCollision, EHexobjectGroup } from '../abstraction/hexobject-abstraction';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { EHexActionType } from '../enums/hex-action-type';
import type { TContentEntries } from './content-schema';
import { DELVE_CONSTRUCTION_CONTENT } from './delve-constructions.content';
import { CAVE_CHEST_TABLE_ID } from './loot-tables.content';
import { TREASURE_SEEKER_MAP_KEY } from '../registry/quest-map-key';

export const CONSTRUCTION_CONTENT = {
  [HEXOBJECT_KEYS.TREASURE_MAP]: {
    hexobjectKey: HEXOBJECT_KEYS.TREASURE_MAP,
    dimension: EDimension.EARTH,
    tags: ['portal'],
    groupType: EHexobjectGroup.CONSTRUCTION,
    isInteractable: true,
    title: 'content.treasureMap.title',
    subtitle: 'content.treasureMap.subtitle',
    description: 'content.treasureMap.description',
    collision: EHexCollision.SOLID,
    spritePath: '/hex-assets/hex-constructs/quests/treasure-map-hex.png',
    construction: { integrity: 1000, isLocked: false },
    actions: {
      [EHexActionType.OPEN]: {
        label: 'Open',
        requiredTool: HEXOBJECT_KEYS.HAND,
        willCost: 0,
        destination: { type: 'QUEST', mapKey: TREASURE_SEEKER_MAP_KEY },
      },
    },
  },
  [HEXOBJECT_KEYS.KNOWLEDGE_BOOK]: {
    hexobjectKey: HEXOBJECT_KEYS.KNOWLEDGE_BOOK,
    dimension: EDimension.EARTH,
    tags: ['challenge'],
    groupType: EHexobjectGroup.CONSTRUCTION,
    isInteractable: true,
    title: 'content.knowledgeBook.title',
    subtitle: 'content.knowledgeBook.subtitle',
    description: 'content.knowledgeBook.description',
    collision: EHexCollision.SOLID,
    spritePath: '/hex-assets/hex-constructs/open-book-table-token-image.png',
    construction: { integrity: 1000, isLocked: false },
    actions: {
      [EHexActionType.USE]: {
        label: 'knowledge.open',
        requiredTool: HEXOBJECT_KEYS.HAND,
        willCost: 0,
      },
    },
  },
  [HEXOBJECT_KEYS.CAMPING_ENTRANCE]: {
    hexobjectKey: HEXOBJECT_KEYS.CAMPING_ENTRANCE,
    dimension: EDimension.EARTH,
    tags: ['portal'],
    groupType: EHexobjectGroup.CONSTRUCTION,
    isInteractable: true,
    title: 'Camping Gate',
    subtitle: 'Camping',
    description: 'This is the Camping',
    collision: EHexCollision.SOLID,
    spritePath: '/hex-assets/hex-constructs/camping-door-hex.png',
    construction: { integrity: 1000, isLocked: false },
    actions: {
      [EHexActionType.ENTER]: {
        label: 'Enter',
        durationMs: 400,
        willCost: 0,
      },
    },
    enter: {
      type: 'WORLD',
      transition: {
        from: ['surface'],
        to: { source: 'BOARD', board: 'camping' },
        arrival: 'RETURN_GATE',
      },
    },
  },

  [HEXOBJECT_KEYS.HERO_PORTAL_ENDPOINT]: {
    hexobjectKey: HEXOBJECT_KEYS.HERO_PORTAL_ENDPOINT,
    dimension: EDimension.HEAVEN,
    sharedWith: 'all',
    tags: ['portal'],
    groupType: EHexobjectGroup.CONSTRUCTION,
    placement: { terrain: 'PASSABLE', avoidExit: true },
    isInteractable: true,
    title: 'Hero Portal',
    subtitle: 'Way home',
    description: 'A passage between the camp and the place where the scroll was used.',
    collision: EHexCollision.SOLID,
    spritePath: '/hex-assets/hex-constructs/hero-portal/portal-runes-frame.png',
    construction: { integrity: 1000, isLocked: false },
    actions: {
      [EHexActionType.ENTER]: { label: 'Enter', requiredTool: HEXOBJECT_KEYS.HAND, willCost: 0 },
    },
    enter: {
      type: 'HERO_PORTAL',
      requires: [{ kind: 'TELEPORT', refusal: 'TELEPORT_LOCKED' }],
    },
  },
  [HEXOBJECT_KEYS.HEAVEN_PORTAL]: {
    hexobjectKey: HEXOBJECT_KEYS.HEAVEN_PORTAL,
    dimension: EDimension.HEAVEN,
    sharedWith: [EDimension.EARTH],
    tags: ['portal'],
    groupType: EHexobjectGroup.CONSTRUCTION,
    isInteractable: true,
    title: 'content.heavenPortal.title',
    subtitle: 'content.heavenPortal.subtitle',
    description: 'content.heavenPortal.description',
    collision: EHexCollision.SOLID,
    spritePath: '/hex-assets/hex-constructs/heaven/heaven-portal/heaven-portal.png',
    construction: { integrity: 1000, isLocked: false },
    actions: {
      [EHexActionType.ENTER]: { label: 'Enter', requiredTool: HEXOBJECT_KEYS.HAND, willCost: 0 },
    },
    enter: {
      type: 'WORLD',
      requires: [{ kind: 'TELEPORT', refusal: 'ANGELS_ONLY', freeFrom: EDimension.HEAVEN }],
      transition: {
        from: ['surface'],
        to: { source: 'BOARD', board: 'aurora' },
        arrival: 'RETURN_GATE',
        crossesDimension: true,
      },
    },
  },
  ...DELVE_CONSTRUCTION_CONTENT,

  [HEXOBJECT_KEYS.HOMELAND_GATE]: {
    hexobjectKey: HEXOBJECT_KEYS.HOMELAND_GATE,
    dimension: EDimension.EARTH,
    tags: ['portal'],
    groupType: EHexobjectGroup.CONSTRUCTION,
    isInteractable: true,
    title: 'Homeland Gate',
    subtitle: 'Silesia',
    description: 'This is the Silesia entrance!',
    collision: EHexCollision.SOLID,
    spritePath: '/hex-assets/hex-constructs/camping-door-hex.png',
    construction: { integrity: 1000, isLocked: false },
    actions: {
      [EHexActionType.ENTER]: {
        label: 'Enter',
        durationMs: 400,
        willCost: 0,
      },
    },
    enter: {
      type: 'WORLD',
      transition: {
        from: ['camp'],
        to: { source: 'BOARD', board: 'silesia' },
        arrival: 'RETURN_GATE',
      },
    },
  },

  [HEXOBJECT_KEYS.FIREPLACE]: {
    hexobjectKey: HEXOBJECT_KEYS.FIREPLACE,
    dimension: EDimension.EARTH,
    tags: ['rest'],
    groupType: EHexobjectGroup.CONSTRUCTION,
    isInteractable: true,
    title: 'Fireplace',
    subtitle: 'Rest spot',
    description: 'This is the best place to relex!',
    collision: EHexCollision.SOLID,
    spritePath: `/hex-assets/hex-constructs/${HEXOBJECT_KEYS.FIREPLACE}-token-image.png`,
    construction: { integrity: 1000, isLocked: false },
    actions: {
      [EHexActionType.USE]: {
        label: 'Use',
        durationMs: 10_000,
        requiredTool: HEXOBJECT_KEYS.HAND,
        willCost: 1,
      },
    },
    heal: { amountPerTick: 1 },
  },

  'healing-spring': {
    hexobjectKey: 'healing-spring',
    dimension: EDimension.EARTH,
    tags: ['rest'],
    groupType: EHexobjectGroup.CONSTRUCTION,
    isInteractable: true,
    title: 'Healing Spring',
    subtitle: 'Rest spot',
    description: 'A spring whose waters mend wounds faster than a campfire.',
    collision: EHexCollision.SOLID,
    // Placeholder art — reuses the fireplace sprite until this gets its own asset.
    spritePath: `/hex-assets/hex-constructs/${HEXOBJECT_KEYS.FIREPLACE}-token-image.png`,
    construction: { integrity: 1000, isLocked: false },
    actions: {
      [EHexActionType.USE]: {
        label: 'Use',
        durationMs: 10_000,
        requiredTool: HEXOBJECT_KEYS.HAND,
        willCost: 1,
      },
    },
    heal: { amountPerTick: 2 },
  },

  [HEXOBJECT_KEYS.WOOD_AND_LEAVES]: {
    hexobjectKey: HEXOBJECT_KEYS.WOOD_AND_LEAVES,
    dimension: EDimension.EARTH,
    groupType: EHexobjectGroup.CONSTRUCTION,
    isInteractable: false,
    title: 'Nature',
    subtitle: 'Decoration',
    description: 'This is the nature!',
    collision: EHexCollision.SOLID,
    spritePath: '/hex-assets/hex-resources/tree-hex.png',
    construction: { integrity: 0, isLocked: false },
  },

  [HEXOBJECT_KEYS.CHEST]: {
    hexobjectKey: HEXOBJECT_KEYS.CHEST,
    dimension: EDimension.EARTH,
    tags: ['treasure'],
    groupType: EHexobjectGroup.CONSTRUCTION,
    isInteractable: true,
    title: 'Chest',
    subtitle: 'Treasure',
    description: 'A locked chest. Someone left it here.',
    collision: EHexCollision.SOLID,
    spritePath: '/hex-assets/hex-loot/chest-token.png',
    construction: {
      integrity: 1000,
      isLocked: false,
      chestType: EChestType.LOOT,
      lootTableId: CAVE_CHEST_TABLE_ID,
    },
    actions: {
      [EHexActionType.OPEN]: {
        label: 'Open',
        requiredTool: HEXOBJECT_KEYS.HAND,
        willCost: 2,
      },
    },
  },

  [HEXOBJECT_KEYS.CHEST_OPEN]: {
    hexobjectKey: HEXOBJECT_KEYS.CHEST_OPEN,
    dimension: EDimension.EARTH,
    groupType: EHexobjectGroup.CONSTRUCTION,
    isInteractable: false,
    title: 'Open Chest',
    subtitle: 'Empty',
    description: 'The lid is up and nothing is left inside.',
    collision: EHexCollision.SOLID,
    spritePath: '/hex-assets/hex-loot/chest-token.png',
    construction: { integrity: 1000, isLocked: false, chestType: EChestType.LOOT },
  },

  [HEXOBJECT_KEYS.STASH_CHEST]: {
    hexobjectKey: HEXOBJECT_KEYS.STASH_CHEST,
    dimension: EDimension.EARTH,
    groupType: EHexobjectGroup.CONSTRUCTION,
    isInteractable: true,
    title: 'Stash Chest',
    subtitle: 'Storage',
    description: 'A shared storage crate for the camp.',
    collision: EHexCollision.SOLID,
    spritePath: '/hex-assets/hex-loot/stash-chest-token-image.png',
    construction: { integrity: 1000, isLocked: false, chestType: EChestType.STASH },
    actions: {
      [EHexActionType.OPEN]: {
        label: 'Open',
        requiredTool: HEXOBJECT_KEYS.HAND,
        willCost: 0,
      },
    },
  },

  [HEXOBJECT_KEYS.TRADER_STALL]: {
    hexobjectKey: HEXOBJECT_KEYS.TRADER_STALL,
    dimension: EDimension.EARTH,
    groupType: EHexobjectGroup.CONSTRUCTION,
    isInteractable: true,
    title: 'content.traderStall.title',
    subtitle: 'content.traderStall.subtitle',
    description: 'content.traderStall.description',
    collision: EHexCollision.SOLID,
    spritePath: '/hex-assets/hex-constructs/camping/shop-hex.png',
    construction: { integrity: 1000, isLocked: false },
    actions: {
      [EHexActionType.OPEN]: {
        label: 'Enter',
        requiredTool: HEXOBJECT_KEYS.HAND,
        willCost: 0,
      },
    },
  },

  'training-grounds': {
    hexobjectKey: 'training-grounds',
    dimension: EDimension.EARTH,
    groupType: EHexobjectGroup.CONSTRUCTION,
    isInteractable: true,
    title: 'content.trainingGrounds.title',
    subtitle: 'content.trainingGrounds.subtitle',
    description: 'content.trainingGrounds.description',
    collision: EHexCollision.SOLID,
    spritePath: '/hex-assets/hex-constructs/camping/training-grounds-hex.png',
    construction: { integrity: 1000, isLocked: false },
    actions: {
      [EHexActionType.ENTER]: {
        label: 'Enter',
        requiredTool: HEXOBJECT_KEYS.HAND,
        willCost: 0,
      },
    },
  },

  [HEXOBJECT_KEYS.QUEST_BOARD]: {
    hexobjectKey: HEXOBJECT_KEYS.QUEST_BOARD,
    dimension: EDimension.EARTH,
    groupType: EHexobjectGroup.CONSTRUCTION,
    isInteractable: true,
    title: 'content.questBoard.title',
    subtitle: 'content.questBoard.subtitle',
    description: 'content.questBoard.description',
    collision: EHexCollision.SOLID,
    spritePath: '/hex-assets/hex-constructs/camping/quests-hex.png',
    construction: { integrity: 1000, isLocked: false },
    actions: {
      [EHexActionType.USE]: {
        label: 'tool.read',
        requiredTool: HEXOBJECT_KEYS.HAND,
        willCost: 0,
      },
    },
  },

  saw: {
    hexobjectKey: 'saw',
    dimension: EDimension.UNDERWORLD,
    groupType: EHexobjectGroup.CONSTRUCTION,
    isInteractable: false,
    title: 'content.battle.saw.title',
    collision: EHexCollision.NONE,
    spritePath: '/hex-assets/hex-constructs/saw-token.png',
    construction: { integrity: 1000, isLocked: false },
    battle: { hazard: true },
  },

  [HEXOBJECT_KEYS.GRAVE]: {
    hexobjectKey: HEXOBJECT_KEYS.GRAVE,
    dimension: EDimension.UNDERWORLD,
    groupType: EHexobjectGroup.CONSTRUCTION,
    isInteractable: false,
    title: 'Grave',
    subtitle: 'A fallen enemy rests here.',
    description: 'A fresh grave marks a fallen enemy.',
    collision: EHexCollision.NONE,
    construction: { integrity: 1000, isLocked: false },
  },
} satisfies TContentEntries;
