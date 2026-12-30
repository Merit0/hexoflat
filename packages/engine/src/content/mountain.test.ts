import { describe, expect, it } from 'vitest';
import { CONTENT } from './content-map';
import { getPrototype } from './content-accessors';
import { EHexActionType } from '../enums/hex-action-type';
import { EHexCollision } from '../abstraction/hexobject-abstraction';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';

describe('mountain (a rock wall you can mine through)', () => {
  const mountain = CONTENT[HEXOBJECT_KEYS.MOUNTAIN];
  const boulder = CONTENT[HEXOBJECT_KEYS.BOULDER];

  it('blocks like a wall but is mined with the same tool and cost as a boulder', () => {
    expect(mountain.collision).toBe(EHexCollision.SOLID);
    expect(mountain.actions?.[EHexActionType.MINE]).toEqual(boulder.actions?.[EHexActionType.MINE]);
    expect(mountain.spritePath).toBe(boulder.spritePath);
  });

  it('carries its visibility and stone background to the placed object', () => {
    const proto = getPrototype(HEXOBJECT_KEYS.MOUNTAIN);
    expect(proto.alwaysVisible).toBe(true);
    expect(proto.tileBackground).toBe('/hex-assets/board-hexes/stone-hex.png');
    expect(getPrototype(HEXOBJECT_KEYS.BOULDER).alwaysVisible).toBeUndefined();
  });
});
