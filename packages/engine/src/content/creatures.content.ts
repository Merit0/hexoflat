import { EDimension } from '../dimensions/dimensions';
import { EHexCollision, EHexobjectGroup } from '../abstraction/hexobject-abstraction';
import { EHexActionType } from '../enums/hex-action-type';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import type { ISquad } from '../abstraction/hexobject-abstraction';
import type { TContentEntries, TContentEntry } from './content-schema';

const SQUAD_SPRITES = {
  skeleton: '/enemy-assets/enemies-sprites/skeleton-hex.png',
  skeletonKing: '/enemy-assets/boss-hex-images/skeleton-king-hex.png',
} as const;

const GRAVE_SPRITE = '/hex-assets/hex-constructs/battle/grave-hex.png';

const SQUAD_ACTIONS = {
  [EHexActionType.ATTACK]: {
    label: 'squad.attack',
    durationMs: 0,
    willCost: 2,
    destination: { type: 'BATTLE' as const },
  },
  [EHexActionType.SCOUT]: { label: 'squad.scout', durationMs: 0, willCost: 1 },
};

function squadContent(
  key: string,
  sprite: keyof typeof SQUAD_SPRITES,
  squad: Omit<ISquad, 'tableRule' | 'battlefieldBiome'>,
): TContentEntry {
  return {
    hexobjectKey: key,
    dimension: EDimension.UNDERWORLD,
    tags: ['enemy'],
    groupType: EHexobjectGroup.CREATURE,
    isInteractable: true,
    title: `content.${key}.title`,
    description: `content.${key}.tableRule`,
    collision: EHexCollision.SOLID,
    spritePath: SQUAD_SPRITES[sprite],
    actions: SQUAD_ACTIONS,
    creature: {
      name: `content.${key}.title`,
      hp: squad.members.length,
      hpMax: squad.members.length,
      attack: 1,
      faction: 'enemy',
      squad: { ...squad, battlefieldBiome: 'crypt', tableRule: `content.${key}.tableRule` },
    },
  };
}

function battleCreatureContent(
  key: string,
  sprite: keyof typeof SQUAD_SPRITES,
  hp: number,
): TContentEntry {
  return {
    hexobjectKey: key,
    dimension: EDimension.UNDERWORLD,
    tags: ['enemy'],
    groupType: EHexobjectGroup.CREATURE,
    isInteractable: true,
    title: `content.battle.${key}.title`,
    description: `content.battle.${key}.tableRule`,
    collision: EHexCollision.SOLID,
    spritePath: SQUAD_SPRITES[sprite],
    remainsSpritePath: GRAVE_SPRITE,
    creature: {
      name: `content.battle.${key}.title`,
      hp,
      hpMax: hp,
      attack: 1,
      faction: 'enemy',
    },
  };
}

export const CREATURE_CONTENT = {
  [HEXOBJECT_KEYS.LONE_SKELETON]: squadContent(HEXOBJECT_KEYS.LONE_SKELETON, 'skeleton', {
    members: ['skeleton-warrior'],
    watcher: false,
    boss: false,
  }),
  [HEXOBJECT_KEYS.SKELETON_PACK]: squadContent(HEXOBJECT_KEYS.SKELETON_PACK, 'skeleton', {
    members: ['skeleton-warrior', 'skeleton-warrior'],
    watcher: false,
    boss: false,
  }),
  'archer-watch': squadContent('archer-watch', 'skeleton', {
    members: ['skeleton-archer', 'skeleton-archer'],
    watcher: true,
    boss: false,
  }),
  [HEXOBJECT_KEYS.BONE_COURT]: squadContent(HEXOBJECT_KEYS.BONE_COURT, 'skeletonKing', {
    members: ['skeleton-king', 'skeleton-warrior', 'skeleton-warrior'],
    watcher: false,
    boss: true,
  }),

  'skeleton-warrior': battleCreatureContent('skeleton-warrior', 'skeleton', 5),
  'skeleton-king': battleCreatureContent('skeleton-king', 'skeletonKing', 13),
  'skeleton-archer': battleCreatureContent('skeleton-archer', 'skeleton', 2),

  [HEXOBJECT_KEYS.HERO]: {
    hexobjectKey: HEXOBJECT_KEYS.HERO,
    dimension: EDimension.EARTH,
    groupType: EHexobjectGroup.CREATURE,
    isInteractable: false,
    title: 'content.battle.hero.title',
    collision: EHexCollision.NONE,
    spritePath: '/hero-asssets/human-hex.png',
    creature: {
      name: 'content.battle.hero.title',
      hp: 6,
      hpMax: 6,
      attack: 1,
      faction: 'friendly',
    },
  },

  [HEXOBJECT_KEYS.SKELETOR]: {
    hexobjectKey: HEXOBJECT_KEYS.SKELETOR,
    dimension: EDimension.UNDERWORLD,
    tags: ['enemy'],
    groupType: EHexobjectGroup.CREATURE,
    isInteractable: true,
    title: 'content.skeletor.title',
    subtitle: 'content.skeletor.subtitle',
    description: 'content.skeletor.description',
    collision: EHexCollision.SOLID,
    spritePath: '/enemy-assets/enemies-sprites/skeleton-hex.png',
    creature: {
      name: 'content.skeletor.title',
      hp: 2,
      hpMax: 15,
      attack: 1,
      faction: 'enemy',
      visionRange: 3,
    },
  },

  emitter: {
    hexobjectKey: 'emitter',
    dimension: EDimension.UNDERWORLD,
    tags: ['enemy'],
    groupType: EHexobjectGroup.CREATURE,
    isInteractable: true,
    title: 'content.emitter.title',
    subtitle: 'content.emitter.subtitle',
    description: 'content.emitter.description',
    collision: EHexCollision.SOLID,
    spritePath: '/enemy-assets/boss-hex-images/emitter-token-image.png',
    creature: {
      name: 'content.emitter.title',
      hp: 30,
      hpMax: 30,
      attack: 1,
      faction: 'enemy',
      visionRange: 3,
    },
  },

  inferno: {
    hexobjectKey: 'inferno',
    dimension: EDimension.UNDERWORLD,
    tags: ['enemy'],
    groupType: EHexobjectGroup.CREATURE,
    isInteractable: true,
    title: 'content.inferno.title',
    subtitle: 'content.inferno.subtitle',
    description: 'content.inferno.description',
    collision: EHexCollision.SOLID,
    spritePath: '/enemy-assets/boss-hex-images/inferno-token-image.png',
    creature: {
      name: 'content.inferno.title',
      hp: 100,
      hpMax: 100,
      attack: 1,
      faction: 'enemy',
      visionRange: 4,
    },
  },
} satisfies TContentEntries;
