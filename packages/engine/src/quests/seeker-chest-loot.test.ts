import { describe, expect, it } from 'vitest';
import { LOOT_TABLES } from '../content/loot-tables.content';
import { rollLoot } from '../loot';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { deriveStream } from '../utils/random-seeded';
import { projectQuestForClient } from './projection';
import { lootTableMaxSellValue, SEEKER_CARDS } from './seeker-content';
import { followTruth, startQuest } from './seeker-test-setup';

function atChest(seed: string, id = 'seeker-1') {
  const state = startQuest(id, seed);
  return { state, end: followTruth(state, SEEKER_CARDS.find((c) => c.id === id)!.params.steps) };
}

describe('REQ-QST-032 nothing tells a real chest from a lure before OPEN', () => {
  it('projects the same shape and never names the kind or the table', () => {
    const { end } = atChest('proj-a');
    const real = JSON.stringify(projectQuestForClient(end.run));
    const lure = structuredClone(end.run);
    lure.chest = { ...lure.chest!, kind: 'lure' };
    expect(JSON.stringify(projectQuestForClient(lure))).toBe(real);
    expect(real).not.toMatch(/lure|real|loot|table|seed|trail/i);
  });
});

describe('REQ-QST-022 the chest of each card stays inside the card limit', () => {
  for (const card of SEEKER_CARDS) {
    it(`${card.id}: 10000 rolls never sell for more than ${card.maxSellValue}`, () => {
      const table = LOOT_TABLES[card.params.chestLootTableId];
      expect(lootTableMaxSellValue(table)).toBeLessThanOrEqual(card.maxSellValue);
      let best = 0;
      for (let i = 0; i < 10000; i += 1) {
        const drops = rollLoot(table, deriveStream(`eco-${card.id}-${i}`, 'roll'));
        const value = drops.reduce(
          (sum, drop) =>
            sum +
            (drop.itemKey === HEXOBJECT_KEYS.COINS
              ? drop.amount
              : lootTableMaxSellValue({
                  ...table,
                  rolls: [1, 1],
                  guaranteed: [],
                  entries: [
                    { itemKey: drop.itemKey, weight: 1, amount: [drop.amount, drop.amount] },
                  ],
                })),
          0,
        );
        best = Math.max(best, value);
      }
      expect(best).toBeLessThanOrEqual(card.maxSellValue);
      expect(best).toBeGreaterThan(0);
    });
  }
});
