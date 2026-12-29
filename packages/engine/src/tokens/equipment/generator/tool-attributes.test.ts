import { describe, expect, it } from 'vitest';
import { ATTRIBUTE_PROFILES } from '../../../content/attribute-profiles.content';
import { EQUIPMENT_ATTRIBUTES } from '../../../content/equipment-attributes.content';
import { EQUIPMENT_TYPES } from '../../../content/item-types.content';
import { AttributeRegistry } from '../../registries';
import { HERO_STATS } from '../equipment-keys';
import { createEquipmentAttributeGenerator } from './create-equipment-attribute-generator';
import { rollFor, seeds, TIERS, typeOf } from './generator-test-setup';
import { RegistryAttributePoolFilter } from './pool-filter';

const registry = new AttributeRegistry(EQUIPMENT_ATTRIBUTES);
const generator = createEquipmentAttributeGenerator(registry, ATTRIBUTE_PROFILES);
const filter = new RegistryAttributePoolFilter(registry);
const TOOLS = ['axe', 'pickaxe'] as const;

function poolOf(key: string, tier: (typeof TIERS)[number]): string[] {
  const type = typeOf(key);
  const profile = ATTRIBUTE_PROFILES[`tier-${tier}`];
  return filter.poolFor({ profile, group: type.group, type }).map((entry) => entry.key);
}

describe('REQ-RT-048 a tool changes no harvest', () => {
  it('REQ-RT-048 no attribute, profile or stat of a harvest is left', () => {
    expect(EQUIPMENT_ATTRIBUTES.map(({ key }) => key)).not.toContain('yield');
    expect(HERO_STATS).not.toContain('harvestBonus');
    for (const tier of TIERS)
      expect(ATTRIBUTE_PROFILES[`tier-${tier}`].attributes).not.toHaveProperty('yield');
  });
});

describe('REQ-RT-049 the attributes that a tool can roll', () => {
  it.each(TOOLS)('REQ-RT-049 the pool of the %s is valid and holds one attribute', (key) => {
    for (const tier of TIERS) expect(poolOf(key, tier)).toEqual(['will']);
  });

  it.each(TOOLS)('REQ-RT-049 a roll of two attributes gives the %s only one', (key) => {
    for (const tier of TIERS) {
      const samples = seeds(2000);
      const histogram = [0, 0, 0];
      for (const seed of samples) {
        const rolled = rollFor(generator, typeOf(key), tier, seed);
        expect(rolled).toEqual(rollFor(generator, typeOf(key), tier, seed));
        histogram[rolled.length] += 1;
      }
      const [none] = ATTRIBUTE_PROFILES[`tier-${tier}`].countWeights;
      const share = (histogram[0] / samples.length) * 100;
      expect(Math.abs(share - none)).toBeLessThanOrEqual(5);
      expect(histogram[2]).toBe(0);
    }
  });

  it('REQ-RT-049 the tools and the ring have fewer attributes than the highest count', () => {
    const short = EQUIPMENT_TYPES.filter(({ key }) =>
      TIERS.some((tier) => poolOf(key, tier).length < ATTRIBUTE_PROFILES[`tier-${tier}`].maxCount),
    ).map(({ key }) => key);
    expect(short).toEqual([...TOOLS, 'ring']);
  });
});
