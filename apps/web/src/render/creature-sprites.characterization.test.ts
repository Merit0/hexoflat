import { expect, it } from 'vitest';
import { HERO_SPRITE } from './creature-sprites';

it('REQ-BT-20 the world hero sprite is the hero type sprite', () => {
  expect(HERO_SPRITE).toBe('/hero-asssets/human-hex.png');
});
