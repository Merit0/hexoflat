import { EDimension } from '../dimensions/dimensions';
import { EHexCollision, EHexobjectGroup, ETokenType } from '../abstraction/hexobject-abstraction';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import type { TContentEntries } from './content-schema';

export type TToolKeys =
  typeof HEXOBJECT_KEYS.AXE | typeof HEXOBJECT_KEYS.HAND | typeof HEXOBJECT_KEYS.PICKAXE;

export const TOOL_WEAR_RULE = {
  tableRule: {
    en: 'Each tool card holds wear tokens, each use removes its wear cost, and a tool with none left can never be used or restored.',
    uk: 'На картці кожного інструмента лежать жетони міцності, кожне застосування знімає їх за ціною дії, а інструмент без жетонів більше не можна використати чи відновити.',
  },
};

export const TOOL_CONTENT = {
  [HEXOBJECT_KEYS.AXE]: {
    hexobjectKey: HEXOBJECT_KEYS.AXE,
    dimension: EDimension.EARTH,
    groupType: EHexobjectGroup.TOOL,
    isInteractable: true,
    title: 'Axe',
    subtitle: 'Tool',
    description:
      'This is the Axe! Use it to cut the trees. This tool can make damage! It is very durable.',
    coinPrice: 60,
    collision: EHexCollision.SOLID,
    spritePath: '/hex-assets/hex-loot/axe-token.png',
    tool: {
      durability: 100,
      durabilityMax: 100,
      attackMultiplier: 1,
      capabilities: { canAttack: true },
      traits: { weightKG: 1 },
    },
  },

  [HEXOBJECT_KEYS.PICKAXE]: {
    hexobjectKey: HEXOBJECT_KEYS.PICKAXE,
    dimension: EDimension.EARTH,
    groupType: EHexobjectGroup.TOOL,
    isInteractable: true,
    title: 'Pickaxe',
    subtitle: 'Tool',
    description:
      'This is the Pickaxe! Use it to mine the resources. This tool can make damage! It is very durable.',
    coinPrice: 60,
    collision: EHexCollision.SOLID,
    spritePath: `/hex-assets/hex-tools/${HEXOBJECT_KEYS.PICKAXE}-token-image.png`,
    tool: {
      durability: 100,
      durabilityMax: 100,
      attackMultiplier: 1,
      capabilities: { canAttack: true },
      traits: { weightKG: 1.5 },
    },
  },

  [HEXOBJECT_KEYS.HAND]: {
    hexobjectKey: HEXOBJECT_KEYS.HAND,
    dimension: EDimension.EARTH,
    groupType: EHexobjectGroup.TOOL,
    isInteractable: true,
    title: 'Hand',
    subtitle: 'Tool',
    description: 'This is the Hand! Use it to pick something.',
    collision: EHexCollision.NONE,
    occupiesCell: false,
    spritePath: `/hex-assets/hex-tools/${HEXOBJECT_KEYS.HAND}-hex.png`,
    tool: {
      durability: 1000000,
      durabilityMax: 1000000,
      attackMultiplier: 0.1,
      defense: 0.1,
      tokenType: { kind: ETokenType.IDOL, boss: false },
      capabilities: {
        canPickup: true,
        canEnter: true,
        canUse: true,
        canOpen: true,
        canAttack: true,
        canBlock: true,
        canScout: true,
      },
      traits: { weightKG: 0 },
    },
  },
} satisfies TContentEntries;
