import { describe, expect, it } from 'vitest';
import { coinPriceOf } from '../content/content-accessors';
import { HARVESTED_ITEM_CONTENT } from '../content/harvested-items.content';
import { TRADERS } from '../content/traders.content';
import { traderProblems } from '../content/validate-content';
import type { THexobjectKey } from '../registry/hexobjects-registry';
import { emptyListings } from './listing-state';
import { planBuy } from './plan-buy';
import { planDeal } from './plan-deal';
import { planList } from './plan-listing';
import { planSell } from './plan-sell';
import { COINS, ILVA, inventoryWith, traderWith } from './trade-test-setup';
import { sellUnitPrice } from './trader-view';

const ITEMS = Object.keys(HARVESTED_ITEM_CONTENT) as THexobjectKey[];

describe('REQ-RT-056 a harvested item without a price is not traded', () => {
  it('REQ-RT-056 the log, the stone and the diamond have no price', () => {
    expect([...ITEMS].sort()).toEqual(['diamond', 'stone', 'wooden-log']);
    for (const key of ITEMS) {
      expect(coinPriceOf(key)).toBeNull();
      expect(sellUnitPrice(ILVA, key)).toBeNull();
    }
  });

  it.each(ITEMS)('REQ-RT-056 the trader does not take %s, for no price at all', (key) => {
    const inventory = inventoryWith({ 0: [COINS, 5], 1: [key, 3] });
    const trader = traderWith([]);
    const before = structuredClone({ inventory, trader });

    for (const expectedPrice of [0, 1, 3])
      for (const amount of [undefined, 1])
        expect(planSell(inventory, trader, 1, { split: false, expectedPrice, amount })).toEqual({
          ok: false,
          reason: 'NOT_TRADEABLE',
          price: null,
        });

    expect({ inventory, trader }).toEqual(before);
  });

  it.each(ITEMS)('REQ-RT-056 %s cannot be bought or guessed from a shelf', (key) => {
    const inventory = inventoryWith({ 0: [COINS, 5] });
    const shelf = traderWith([[key, 1]]);
    const offer = traderWith([]);
    offer.state.goods[0] = { key, amount: 1, discountPercent: 50 };

    expect(
      planBuy(inventory, shelf, { list: 'goods', index: 0 }, 'auto', {
        split: false,
        expectedPrice: 0,
      }),
    ).toMatchObject({ ok: false, reason: 'NOT_TRADEABLE' });
    expect(planDeal(inventory, offer, 0, 'auto', 1)).toMatchObject({
      kind: 'refused',
      result: { reason: 'NOT_DISCOUNTED' },
    });
  });

  it.each(ITEMS)('REQ-RT-056 %s stays in the bag, also at a price of the hero', (key) => {
    const inventory = inventoryWith({ 1: [key, 3] });
    const before = structuredClone(inventory);

    expect(planList(inventory, emptyListings(), 1, 10)).toEqual({
      ok: false,
      reason: 'NOT_TRADEABLE',
    });

    expect(inventory).toEqual(before);
  });

  it.each(ITEMS)('REQ-RT-056 the content check refuses a trader with %s', (key) => {
    const { ilva } = TRADERS;
    const pool = [...ilva.pool, { key, weight: 1, min: 1, max: 1 }];

    expect(traderProblems('ilva', { ...ilva, pool })).toContain(`${key} has no coinPrice`);
  });
});
