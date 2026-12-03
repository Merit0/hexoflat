import { EHexCollision, EHexobjectGroup } from '../abstraction/hexobject-abstraction';
import { EDimension } from '../dimensions/dimensions';
import { EHexActionType } from '../enums/hex-action-type';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import type { TContentDefinition } from './content-schema';

type TDelveConstructionKeys =
  | typeof HEXOBJECT_KEYS.CAVE_ENTRANCE
  | typeof HEXOBJECT_KEYS.CAVE_EXIT
  | typeof HEXOBJECT_KEYS.DELVE_DESCENT
  | typeof HEXOBJECT_KEYS.DELVE_EXIT_PORTAL;

export const DELVE_CONSTRUCTION_CONTENT: Record<TDelveConstructionKeys, TContentDefinition> = {
  [HEXOBJECT_KEYS.CAVE_ENTRANCE]: {
    hexobjectKey: HEXOBJECT_KEYS.CAVE_ENTRANCE,
    dimension: EDimension.EARTH,
    tags: ['portal'],
    groupType: EHexobjectGroup.CONSTRUCTION,
    isInteractable: true,
    title: 'Cave Entrance',
    subtitle: 'Forgotten Cave',
    description: 'This is the Cave',
    collision: EHexCollision.SOLID,
    spritePath: `/hex-assets/hex-constructs/${HEXOBJECT_KEYS.CAVE_ENTRANCE}-token-image.png`,
    construction: { integrity: 1000, isLocked: false },
    actions: {
      [EHexActionType.ENTER]: {
        label: 'Enter',
        durationMs: 400,
        requiredTool: HEXOBJECT_KEYS.HAND,
        willCost: 2,
      },
    },
    enter: {
      type: 'WORLD',
      transition: {
        from: ['surface'],
        to: { source: 'DELVE' },
        arrival: 'VISIT',
        crossesDimension: true,
      },
    },
  },

  [HEXOBJECT_KEYS.CAVE_EXIT]: {
    hexobjectKey: HEXOBJECT_KEYS.CAVE_EXIT,
    dimension: EDimension.UNDERWORLD,
    tags: ['portal'],
    groupType: EHexobjectGroup.CONSTRUCTION,
    isInteractable: true,
    title: 'Cave Exit',
    subtitle: 'Silesia',
    description: 'A way back out of the cave',
    collision: EHexCollision.SOLID,
    spritePath: `/hex-assets/hex-constructs/${HEXOBJECT_KEYS.CAVE_EXIT}-token-image.png`,
    construction: { integrity: 1000, isLocked: false },
    actions: {
      [EHexActionType.ENTER]: {
        label: 'Enter',
        durationMs: 400,
        requiredTool: HEXOBJECT_KEYS.HAND,
        willCost: 0,
      },
    },
    enter: {
      type: 'WORLD',
      transition: {
        from: ['delve'],
        to: { source: 'LEVEL_UP', orphanBoard: 'silesia' },
        arrival: 'VISIT',
        crossesDimension: true,
      },
    },
  },

  [HEXOBJECT_KEYS.DELVE_DESCENT]: {
    hexobjectKey: HEXOBJECT_KEYS.DELVE_DESCENT,
    dimension: EDimension.UNDERWORLD,
    tags: ['portal'],
    groupType: EHexobjectGroup.CONSTRUCTION,
    isInteractable: true,
    title: 'content.delveDescent.title',
    subtitle: 'content.delveDescent.subtitle',
    description: 'content.delveDescent.description',
    collision: EHexCollision.SOLID,
    spritePath: `/hex-assets/hex-constructs/${HEXOBJECT_KEYS.CAVE_ENTRANCE}-token-image.png`,
    construction: { integrity: 1000, isLocked: false },
    actions: {
      [EHexActionType.ENTER]: {
        label: 'Enter',
        durationMs: 400,
        requiredTool: HEXOBJECT_KEYS.HAND,
        willCost: 2,
      },
    },
    enter: {
      type: 'WORLD',
      transition: { from: ['delve'], to: { source: 'LEVEL_DOWN' }, arrival: 'VISIT' },
    },
  },

  [HEXOBJECT_KEYS.DELVE_EXIT_PORTAL]: {
    hexobjectKey: HEXOBJECT_KEYS.DELVE_EXIT_PORTAL,
    dimension: EDimension.UNDERWORLD,
    tags: ['portal'],
    groupType: EHexobjectGroup.CONSTRUCTION,
    isInteractable: true,
    title: 'content.delveExitPortal.title',
    subtitle: 'content.delveExitPortal.subtitle',
    description: 'content.delveExitPortal.description',
    collision: EHexCollision.SOLID,
    spritePath: '/hex-assets/hex-constructs/hero-portal/portal-runes-frame.png',
    construction: { integrity: 1000, isLocked: false },
    actions: {
      [EHexActionType.ENTER]: {
        label: 'Enter',
        durationMs: 400,
        requiredTool: HEXOBJECT_KEYS.HAND,
        willCost: 0,
      },
    },
    enter: {
      type: 'WORLD',
      transition: {
        from: ['delve'],
        to: { source: 'VISIT_EXIT' },
        arrival: 'VISIT',
        crossesDimension: true,
      },
    },
  },
};
