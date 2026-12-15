import { EDimension } from '../dimensions/dimensions';
import { EHexCollision, EHexobjectGroup } from '../abstraction/hexobject-abstraction';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { makeResource } from '../utils/resource/resource-utils';
import { EHexActionType } from '../enums/hex-action-type';
import type { TContentEntries } from './content-schema';

export const RESOURCE_CONTENT = {
  [HEXOBJECT_KEYS.TREE]: {
    hexobjectKey: HEXOBJECT_KEYS.TREE,
    dimension: EDimension.EARTH,
    tags: ['resource'],
    groupType: EHexobjectGroup.RESOURCE,
    placement: { requiresUnblocked: true },
    isInteractable: true,
    title: 'Tree',
    subtitle: 'Can be chopped',
    description: 'This is the Tree',
    collision: EHexCollision.SOLID,
    spritePath: '/hex-assets/hex-resources/tree-hex.png',
    resource: makeResource({ cuttable: true }),
    actions: {
      [EHexActionType.CUT]: {
        label: 'Chop',
        durationMs: 5000,
        requiredTool: HEXOBJECT_KEYS.AXE,
        willCost: 1,
      },
    },
    yields: { wood: 1 },
  },

  [HEXOBJECT_KEYS.ROCK]: {
    hexobjectKey: HEXOBJECT_KEYS.ROCK,
    dimension: EDimension.EARTH,
    tags: ['resource'],
    groupType: EHexobjectGroup.RESOURCE,
    placement: { requiresUnblocked: true },
    isInteractable: true,
    title: 'Rock',
    subtitle: 'Can be mined',
    description: 'This is the minable Rock!',
    collision: EHexCollision.SOLID,
    spritePath: `/hex-assets/hex-resources/${HEXOBJECT_KEYS.ROCK}-token-image.png`,
    resource: makeResource({ mineable: true }, { maxAmount: 10000 }),
    actions: {
      [EHexActionType.MINE]: {
        label: 'Mine',
        durationMs: 10000,
        requiredTool: HEXOBJECT_KEYS.PICKAXE,
        willCost: 2,
      },
    },
    yields: { stone: 10 },
    battle: { pushable: { weight: 2 } },
  },

  [HEXOBJECT_KEYS.MOUNTAIN]: {
    hexobjectKey: HEXOBJECT_KEYS.MOUNTAIN,
    dimension: EDimension.EARTH,
    tags: ['resource', 'barrier'],
    groupType: EHexobjectGroup.RESOURCE,
    placement: { requiresUnblocked: true },
    isInteractable: true,
    title: 'Mountain',
    subtitle: 'Can be mined through',
    description: 'A rock wall. Mine it away to open a path.',
    collision: EHexCollision.SOLID,
    spritePath: `/hex-assets/hex-resources/${HEXOBJECT_KEYS.ROCK}-token-image.png`,
    alwaysVisible: true,
    tileBackground: '/hex-assets/board-hexes/stone-hex.png',
    resource: makeResource({ mineable: true }, { maxAmount: 10000 }),
    actions: {
      [EHexActionType.MINE]: {
        label: 'Mine',
        durationMs: 10000,
        requiredTool: HEXOBJECT_KEYS.PICKAXE,
        willCost: 2,
      },
    },
    yields: { stone: 10 },
  },
} satisfies TContentEntries;
