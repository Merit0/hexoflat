import { describe, expect, it } from 'vitest';
import { creatureSprite, HERO_SPRITE, remainsSprite } from './creature-sprites';

const SKELETON = '/enemy-assets/enemies-sprites/skeleton-hex.png';
const KING = '/enemy-assets/boss-hex-images/skeleton-king-hex.png';

describe('REQ-BT-20 battle creature sprites keep their look', () => {
  it.each([
    ['heroes', 'hero', '/hero-asssets/human-hex.png'],
    ['enemies', 'skeleton-warrior', SKELETON],
    ['enemies', 'skeleton-king', KING],
    ['enemies', 'skeleton-archer', SKELETON],
  ] as const)('REQ-BT-20 %s %s is drawn with %s', (_side, kind, sprite) => {
    expect(creatureSprite(kind)).toBe(sprite);
  });

  it.each(['skeleton-warrior', 'skeleton-king', 'skeleton-archer'])(
    'REQ-BT-20 a fallen %s lies as the grave hex',
    (kind) => {
      expect(remainsSprite(kind)).toBe('/hex-assets/hex-constructs/battle/grave-hex.png');
    },
  );

  it('REQ-BT-20 the world hero sprite is the hero type sprite', () => {
    expect(HERO_SPRITE).toBe('/hero-asssets/human-hex.png');
  });
});
