import { describe, expect, it } from 'vitest';
import { EQUIPMENT_ATTRIBUTES } from '../../content/equipment-attributes.content';
import { sampleToken } from '../token-test-setup';
import { resolveItemStats } from './item-stats';
import { resolveHeroStats } from './hero-stats';

describe('EA-16 item stats', () => {
  const item = {
    key: 'axe',
    token: sampleToken({
      type: 'axe',
      name: { kind: 'noun', noun: 'axe' },
      attributes: [
        { key: 'yield', value: 2 },
        { key: 'heart', value: 1 },
        { key: 'trophy', value: 2 },
        { key: 'unknown', value: 100 },
      ],
    }),
  };

  it('REQ-RT-048 resolves only implemented item attributes, an owned yield has no effect', () => {
    const stats = resolveItemStats(item);
    expect(stats).not.toHaveProperty('harvestBonus');
    expect(stats.maxHearts).toBe(0);
    expect(stats.graveLootBonus).toBe(2);
    expect(resolveHeroStats([item]).graveLootBonus).toBe(0);
    expect(resolveItemStats(null).graveLootBonus).toBe(0);
  });

  it('retains deprecated owned attributes and applies the same cap rules', () => {
    const attributes = EQUIPMENT_ATTRIBUTES.map((definition) =>
      definition.key === 'trophy' ? { ...definition, deprecated: true } : definition,
    );
    expect(resolveItemStats(item, attributes).graveLootBonus).toBe(2);
    expect(
      resolveItemStats({
        key: 'axe',
        token: { ...item.token, attributes: [{ key: 'trophy', value: 9 }] },
      }).graveLootBonus,
    ).toBe(2);
  });
});
