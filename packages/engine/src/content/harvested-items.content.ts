import { EDimension } from '../dimensions/dimensions';
import { EHexCollision, EHexobjectGroup, ETokenType } from '../abstraction/hexobject-abstraction';
import { EHexActionType } from '../enums/hex-action-type';
import { HEXOBJECT_KEYS, type TCodeHexobjectKey } from '../registry/hexobjects-registry';
import type { TContentEntries, TContentEntry } from './content-schema';

const PLACEHOLDER_SPRITE = '/hex-assets/items/base/_placeholder.png';

function harvestedItem(
  hexobjectKey: TCodeHexobjectKey,
  texts: string,
  weightKG: number,
  spritePath: string = PLACEHOLDER_SPRITE,
) {
  return {
    hexobjectKey,
    dimension: EDimension.EARTH,
    groupType: EHexobjectGroup.LOOT,
    actorStands: false,
    placement: { terrain: 'PASSABLE' },
    isInteractable: true,
    title: `${texts}.title`,
    subtitle: `${texts}.subtitle`,
    description: `${texts}.description`,
    collision: EHexCollision.SOLID,
    spritePath,
    actions: {
      [EHexActionType.TAKE]: {
        label: 'content.token.take.label',
        requiredTool: HEXOBJECT_KEYS.HAND,
        willCost: 0,
      },
    },
    loot: {
      name: `${texts}.title`,
      amount: 1,
      tokenType: { kind: ETokenType.IDOL, boss: false },
      traits: { stackable: true, stackKey: hexobjectKey, weightKG },
    },
  } satisfies TContentEntry;
}

export const HARVESTED_ITEM_CONTENT = {
  [HEXOBJECT_KEYS.WOODEN_LOG]: harvestedItem(
    HEXOBJECT_KEYS.WOODEN_LOG,
    'content.woodenLog',
    1,
    '/hex-assets/hex-resources/log-token.png',
  ),
  [HEXOBJECT_KEYS.STONE]: {
    ...harvestedItem(
      HEXOBJECT_KEYS.STONE,
      'content.stone',
      1,
      '/hex-assets/hex-constructs/rock-token-hex.png',
    ),
    sharedWith: [EDimension.UNDERWORLD],
  },
  [HEXOBJECT_KEYS.DIAMOND]: {
    ...harvestedItem(HEXOBJECT_KEYS.DIAMOND, 'content.diamond', 0.1),
    sharedWith: [EDimension.UNDERWORLD],
  },
} satisfies TContentEntries;
