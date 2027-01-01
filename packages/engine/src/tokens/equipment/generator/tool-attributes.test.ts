import { describe, expect, it } from 'vitest';
import { ATTRIBUTE_PROFILES } from '../../../content/attribute-profiles.content';
import { EQUIPMENT_ATTRIBUTES } from '../../../content/equipment-attributes.content';
import { EQUIPMENT_TYPES } from '../../../content/item-types.content';
import { TOKEN_CONTENT } from '../../../content/token-content';
import { TOKEN_UNIQUES } from '../../../content/token-uniques.content';
import { EQUIPMENT_CONTENT, equipmentContentFailures } from '../../../content/validate-equipment';
import { ETokenType } from '../../../abstraction/hexobject-abstraction';
import { createTokenFactory } from '../../factory/create-token-factory';
import { priceBandOf } from '../../factory/price-generator';
import { AttributeRegistry } from '../../registries';
import { countWeightsFor } from '../attribute-count-rules';
import { attributeProfilesSchema, type AttributeProfiles } from '../attribute-profile-schema';
import { HERO_STATS } from '../equipment-keys';
import { createEquipmentAttributeGenerator } from './create-equipment-attribute-generator';
import {
  fixtureAttribute,
  rollFor,
  seeds,
  TIERS,
  typeOf,
  withProfileRow,
} from './generator-test-setup';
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

  it('REQ-RT-049 no enabled type can ask for more attributes than it can roll', () => {
    const askedAbove = EQUIPMENT_TYPES.filter(({ key }) =>
      TIERS.some((tier) => {
        const weights = countWeightsFor(ATTRIBUTE_PROFILES[`tier-${tier}`], key);
        return weights.findLastIndex((weight) => weight > 0) > poolOf(key, tier).length;
      }),
    );
    expect(askedAbove.map(({ key, enabled }) => [key, enabled])).toEqual([['ring', false]]);
  });
});

describe('REQ-RT-053 the attribute counts of the harvesting tools', () => {
  it.each(TOOLS)('REQ-RT-053 the %s asks for no attribute or for one', (key) => {
    const weights = TIERS.map((tier) => countWeightsFor(ATTRIBUTE_PROFILES[`tier-${tier}`], key));
    expect(weights).toEqual([
      [55, 45],
      [40, 60],
      [25, 75],
      [10, 90],
    ]);
  });

  it.each(['sword', 'shield', 'ring'])('REQ-RT-053 the %s keeps the shared counts', (key) => {
    for (const tier of TIERS) {
      const profile = ATTRIBUTE_PROFILES[`tier-${tier}`];
      expect(countWeightsFor(profile, key)).toBe(profile.countWeights);
    }
  });

  it.each(TOOLS)('REQ-RT-053 the %s rolls its declared shares, the same for one seed', (key) => {
    for (const tier of TIERS) {
      const samples = seeds(2000);
      const histogram = [0, 0, 0];
      for (const seed of samples) {
        const rolled = rollFor(generator, typeOf(key), tier, seed);
        expect(rolled).toEqual(rollFor(generator, typeOf(key), tier, seed));
        histogram[rolled.length] += 1;
      }
      const [none] = countWeightsFor(ATTRIBUTE_PROFILES[`tier-${tier}`], key);
      expect(Math.abs((histogram[0] / samples.length) * 100 - none)).toBeLessThanOrEqual(5);
      expect(histogram[2]).toBe(0);
    }
  });
});

describe('REQ-RT-054 a tool gets the count that its content asks for', () => {
  const askingForTwo = (key: string): AttributeProfiles => {
    const profiles = structuredClone(ATTRIBUTE_PROFILES);
    for (const tier of TIERS) profiles[`tier-${tier}`].countWeightsByType![key] = [0, 0, 100];
    return profiles;
  };

  it.each(TOOLS)('REQ-RT-054 the content check refuses a %s that asks for two', (key) => {
    expect(equipmentContentFailures({ ...EQUIPMENT_CONTENT, profiles: askingForTwo(key) })).toEqual(
      TIERS.map(
        (tier) =>
          `ATTRIBUTE_COUNT_UNSATISFIABLE: tier-${tier}: type ${key} can ask for 2 attributes, 1 can roll`,
      ),
    );
    expect(() => createTokenFactory({ ...TOKEN_CONTENT, profiles: askingForTwo(key) })).toThrow(
      'ATTRIBUTE_COUNT_UNSATISFIABLE',
    );
  });

  it.each(TOOLS)('REQ-RT-054 the generator refuses the count, it does not cut it', (key) => {
    const broken = createEquipmentAttributeGenerator(registry, askingForTwo(key));
    expect(() => rollFor(broken, typeOf(key), 1, 1)).toThrow('ATTRIBUTE_COUNT_UNSATISFIABLE');
    expect(rollFor(broken, typeOf('sword'), 1, 1)).toEqual(
      rollFor(generator, typeOf('sword'), 1, 1),
    );
  });

  it('REQ-RT-054 the allowlist of a base tool and the attributes of a unique tool count too', () => {
    const [sword] = TOKEN_UNIQUES;
    const authoredAttributes = [{ attribute: 'will', min: 1, max: 1 }];
    const unique = { ...sword, type: 'axe', authoredAttributes };
    expect(() => createTokenFactory(TOKEN_CONTENT, undefined, [unique])).toThrow(
      `unique ${sword.key} can ask for 1 attributes, 0 can roll`,
    );
  });

  it('REQ-RT-054 weights of an unknown type and a wrong sum are refused', () => {
    const unknown = structuredClone(ATTRIBUTE_PROFILES);
    unknown['tier-1'].countWeightsByType!.spade = [100];
    expect(equipmentContentFailures({ ...EQUIPMENT_CONTENT, profiles: unknown })).toEqual([
      'tier-1: countWeightsByType names unknown type spade',
    ]);
    for (const weights of [
      [55, 40],
      [0, 0, 0, 100],
    ]) {
      const wrong = structuredClone(ATTRIBUTE_PROFILES);
      wrong['tier-1'].countWeightsByType!.axe = weights;
      expect(attributeProfilesSchema.safeParse(wrong).success).toBe(false);
    }
  });

  it('REQ-RT-054 an enabled ring with the shared counts would be refused', () => {
    const types = EQUIPMENT_TYPES.map((type) =>
      type.key === 'ring' ? { ...type, enabled: true, strike: 1 } : type,
    );
    expect(equipmentContentFailures({ ...EQUIPMENT_CONTENT, types })).toContain(
      'ATTRIBUTE_COUNT_UNSATISFIABLE: tier-1: type ring can ask for 2 attributes, 1 can roll',
    );
  });

  it.each(TOOLS)(
    'REQ-RT-054 the %s keeps its plain name, and its price follows the count',
    (type) => {
      const factory = createTokenFactory();
      for (const mapTier of TIERS) {
        const counts = new Set<number>();
        for (const seed of seeds(200)) {
          const made = factory.createBase({
            seed: `tool-${seed}`,
            sourceId: 'test:tool',
            n: seed,
            tokenType: ETokenType.SPARK,
            mapTier,
            type,
          });
          if (!made.ok) throw new Error(made.refusal.code);
          const { attributes, name, price } = made.value;
          counts.add(attributes.length);
          const [low, high] = priceBandOf(TOKEN_CONTENT.priceRanges.spark, attributes.length);
          expect(price).toBeGreaterThanOrEqual(low);
          expect(price).toBeLessThanOrEqual(high);
          expect(name).toEqual({ kind: 'noun', noun: type });
        }
        expect([...counts].sort()).toEqual([0, 1]);
      }
    },
  );
});

describe('REQ-RT-055 a later attribute of a tool', () => {
  it('REQ-RT-055 a second attribute and new weights need content only', () => {
    const edge = fixtureAttribute('edge', {
      groups: ['weapon'],
      stat: 'strikeForce',
      onlyTypes: ['axe'],
    });
    const profiles = withProfileRow(ATTRIBUTE_PROFILES, 'edge', {
      weight: { weapon: 10 },
      min: 1,
      max: 1,
      step: 1,
    });
    for (const tier of TIERS)
      profiles[`tier-${tier}`].countWeightsByType = {
        ...profiles[`tier-${tier}`].countWeightsByType,
        axe: [0, 0, 100],
      };
    const attributes = [...EQUIPMENT_ATTRIBUTES, { ...edge, itemMax: 1 }];

    expect(equipmentContentFailures({ ...EQUIPMENT_CONTENT, attributes, profiles })).toEqual([]);
    const later = createEquipmentAttributeGenerator(new AttributeRegistry(attributes), profiles);
    const rolled = rollFor(later, typeOf('axe'), 1, 1).map(({ key }) => key);
    expect(rolled.sort()).toEqual(['edge', 'will']);
    expect(rollFor(later, typeOf('pickaxe'), 1, 1)).toEqual(
      rollFor(generator, typeOf('pickaxe'), 1, 1),
    );
  });
});
