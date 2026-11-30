import { describe, expect, it } from 'vitest';
import { HeroModel } from '../models/hero-model';
import { EDimension } from './dimensions';
import { DEFAULT_HERO_ORIGIN, heroOriginSchema } from './hero-origin';

const DIMENSIONS_LIST = Object.values(EDimension);

describe('DA6: hero origin', () => {
  it('is Nowhere by default, also on a blank hero model', () => {
    expect(DEFAULT_HERO_ORIGIN).toBe(EDimension.NOWHERE);
    expect(new HeroModel().origin).toBe(EDimension.NOWHERE);
  });

  it.each(DIMENSIONS_LIST)('%s is a valid origin', (origin) => {
    expect(heroOriginSchema.parse(origin)).toBe(origin);
  });

  it.each(['gloom', 'NOWHERE', '', null, 4])('the schema refuses %j', (value) => {
    expect(heroOriginSchema.safeParse(value).success).toBe(false);
  });
});
