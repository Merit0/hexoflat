import { EDimension } from '../dimensions/dimensions';
import { EHexCollision, EHexobjectGroup } from '../abstraction/hexobject-abstraction';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { EHexActionType } from '../enums/hex-action-type';
import type { TContentEntries } from './content-schema';

export const RESOURCE_CONTENT = {
  [HEXOBJECT_KEYS.TREE]: {
    hexobjectKey: HEXOBJECT_KEYS.TREE,
    dimension: EDimension.EARTH,
    tags: ['resource'],
    groupType: EHexobjectGroup.RESOURCE,
    isInteractable: true,
    title: 'Tree',
    subtitle: 'Can be chopped',
    description: 'This is the Tree',
    collision: EHexCollision.SOLID,
    spritePath: '/hex-assets/hex-resources/tree-hex.png',
    actions: {
      [EHexActionType.CUT]: {
        label: 'Chop',
        requiredTool: HEXOBJECT_KEYS.AXE,
        willCost: 1,
      },
    },
    twoSided: { back: { type: 'POOL', poolId: 'tree' } },
  },

  [HEXOBJECT_KEYS.BOULDER]: {
    hexobjectKey: HEXOBJECT_KEYS.BOULDER,
    dimension: EDimension.EARTH,
    sharedWith: [EDimension.UNDERWORLD],
    tags: ['resource'],
    groupType: EHexobjectGroup.RESOURCE,
    isInteractable: true,
    title: 'content.boulder.title',
    subtitle: 'content.boulder.subtitle',
    description: 'content.boulder.description',
    collision: EHexCollision.SOLID,
    spritePath: '/hex-assets/hex-resources/rock-token-image.png',
    stack: { max: 5 },
    twoSided: { back: { type: 'POOL', poolId: 'boulder' } },
    actions: {
      [EHexActionType.MINE]: {
        label: 'Mine',
        requiredTool: HEXOBJECT_KEYS.PICKAXE,
        willCost: 2,
      },
    },
    battle: { pushable: { weight: 2 } },
  },

  [HEXOBJECT_KEYS.MOUNTAIN]: {
    hexobjectKey: HEXOBJECT_KEYS.MOUNTAIN,
    dimension: EDimension.EARTH,
    tags: ['resource', 'barrier'],
    groupType: EHexobjectGroup.RESOURCE,
    isInteractable: true,
    title: 'Mountain',
    subtitle: 'Can be mined through',
    description: 'A rock wall. Mine it away to open a path.',
    collision: EHexCollision.SOLID,
    spritePath: '/hex-assets/hex-resources/rock-token-image.png',
    alwaysVisible: true,
    tileBackground: '/hex-assets/board-hexes/stone-hex.png',
    actions: {
      [EHexActionType.MINE]: {
        label: 'Mine',
        requiredTool: HEXOBJECT_KEYS.PICKAXE,
        willCost: 2,
      },
    },
  },
} satisfies TContentEntries;
