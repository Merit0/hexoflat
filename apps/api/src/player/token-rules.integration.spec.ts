import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { TRADERS, type ProgressState } from '@hexoflat/engine';
import { campObjectSpots } from '@hexoflat/engine/content/boards/camp-object-spot';
import type { InventoryState } from '@hexoflat/engine/inventory/inventory-state';
import { HEXOBJECT_KEYS } from '@hexoflat/engine/registry/hexobjects-registry';
import { sellPriceOf } from '@hexoflat/engine/trade/price-of';
import { getHexNeighbors } from '@hexoflat/engine/utils/hex-utils';
import { createTestKit, envelope, type TestKit } from './player-test-kit';

const dbAvailable = inject('dbAvailable');
const { SWORD } = HEXOBJECT_KEYS;
const [STALL] = campObjectSpots(HEXOBJECT_KEYS.TRADER_STALL);
const NEAR_STALL = getHexNeighbors(STALL)[0];

describe.skipIf(!dbAvailable)('LG5b game rules read item tokens (real Postgres)', () => {
  let kit: TestKit;
  beforeAll(() => {
    kit = createTestKit();
  });
  afterAll(async () => {
    await kit.close();
  });

  const progressOf = async (userId: string, heroId: string) =>
    (await kit.service.snapshot(userId, heroId)).aggregates.progress!;

  it('selling a token pays its sell price, which is below its buy price', async () => {
    const { userId, heroId } = await kit.newPlayer();
    const progress = await progressOf(userId, heroId);
    const arrive = envelope(
      heroId,
      'ARRIVE',
      { locationKey: 'camping', mapId: randomUUID(), coordinates: NEAR_STALL },
      progress.revision,
      { aggregate: 'progress' },
    );
    delete (arrive.command.payload as { revision?: number }).revision;
    expect((await kit.service.execute(userId, arrive)).result).toBe('applied');
    const granted = await kit.service.execute(
      userId,
      envelope(heroId, 'DEV_GRANT_ITEM', { key: SWORD, amount: 1 }, 0),
    );
    expect(granted.result).toBe('applied');
    const inventory = granted.aggregates.inventory!;
    const index = (inventory.state as InventoryState).bag.findIndex((cell) => cell?.key === SWORD);
    const sword = (inventory.state as InventoryState).bag[index]!;
    expect(sword.token).toBeDefined();
    const sellPrice = sellPriceOf(TRADERS.ilva, sword)!;
    expect(sellPrice).toBeLessThan(sword.token!.price);

    const sold = await kit.service.execute(
      userId,
      envelope(
        heroId,
        'SHOP_SELL',
        {
          trader: 'ilva',
          from: { container: 'bag', index },
          split: false,
          expectedPrice: sellPrice,
        },
        inventory.revision,
      ),
    );

    expect(sold.result).toBe('applied');
    const buyback = ((await progressOf(userId, heroId)).state as ProgressState).traders.ilva!
      .buyback[0];
    expect(buyback).toMatchObject({ key: SWORD, unitPrice: sellPrice, token: sword.token });
  });
});
