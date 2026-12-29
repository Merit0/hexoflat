import { NO_GEAR } from '../world/hero-sight-test-setup';
import { createServerWorld } from '../world/hero-presence-test-setup';
import { isExplored } from '../world/exploration-test-setup';
import { describe, expect, it } from 'vitest';
import { CONTENT } from './content-map';
import { getPrototype } from './content-accessors';
import { EHexActionType } from '../enums/hex-action-type';
import { EHexCollision } from '../abstraction/hexobject-abstraction';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { tokenIdOn, tokenOn } from '../world/token-commands';
import { testGame } from '../world/game-boards-test-setup';

describe('mountain (a rock wall you can mine through)', () => {
  const mountain = CONTENT[HEXOBJECT_KEYS.MOUNTAIN];
  const rock = CONTENT[HEXOBJECT_KEYS.ROCK];

  it('blocks like a wall but is mined with the same tool and cost as a rock', () => {
    expect(mountain.collision).toBe(EHexCollision.SOLID);
    expect(mountain.actions?.[EHexActionType.MINE]).toEqual(rock.actions?.[EHexActionType.MINE]);
    expect(mountain.spritePath).toBe(rock.spritePath);
  });

  it('carries its visibility and stone background to the placed object', () => {
    const proto = getPrototype(HEXOBJECT_KEYS.MOUNTAIN);
    expect(proto.alwaysVisible).toBe(true);
    expect(proto.tileBackground).toBe('/hex-assets/board-hexes/stone-hex.png');
    expect(getPrototype(HEXOBJECT_KEYS.ROCK).alwaysVisible).toBeUndefined();
  });

  it.skip.each(['silesia', 'silesia-north'] as const)(
    '%s: interior mountains are mineable objects, border mountains stay terrain, and all are in view from the start @needs-tokens:drawn',
    (key) => {
      const { map } = createServerWorld(key, key, '', 'hero', NO_GEAR, testGame());
      const mineable = map.cells.filter(
        (t) => tokenOn(map, t)?.hexobjectKey === HEXOBJECT_KEYS.MOUNTAIN,
      );
      const border = map.cells.filter((t) => t.cellType === 'mountain');

      expect(mineable.length).toBeGreaterThan(20);
      expect(border.length).toBeGreaterThan(20);
      expect(mineable.every((t) => isExplored(map, t.coordinates) && t.cellType === 'ground')).toBe(
        true,
      );
      expect(
        border.every((t) => isExplored(map, t.coordinates) && tokenIdOn(map, t) === null),
      ).toBe(true);
    },
  );
});
