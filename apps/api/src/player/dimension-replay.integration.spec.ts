import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { testItemToken } from '@hexoflat/engine/tokens/item-token-test-setup';
import { mintItem, type InventoryState } from '@hexoflat/engine/inventory/inventory-state';
import { commandJournal, heroAggregates, itemLedger } from '../db/schema';
import { createTestKit, envelope, type TestKit } from './player-test-kit';

describe.skipIf(!inject('dbAvailable'))(
  'dimension metadata on journal replay (real Postgres)',
  () => {
    let kit: TestKit;
    beforeAll(() => {
      kit = createTestKit();
    });
    afterAll(async () => {
      await kit.close();
    });

    it('REQ-SAVE-18 reprojects a stored token without a second move, ledger write or reroll', async () => {
      const { userId, heroId } = await kit.newPlayer();
      const snapshot = await kit.service.snapshot(userId, heroId);
      const inventory = structuredClone(snapshot.aggregates.inventory!.state as InventoryState);
      const cell = mintItem(inventory, 'sword', 1);
      const sword = testItemToken(heroId, 'equipped-sword', 'sword')!;
      await kit.db
        .update(heroAggregates)
        .set({
          state: {
            ...inventory,
            equip: { ...inventory.equip, weapon: { ...cell, token: sword } },
          },
        })
        .where(and(eq(heroAggregates.heroId, heroId), eq(heroAggregates.kind, 'inventory')));
      const command = envelope(
        heroId,
        'MOVE_ITEM',
        {
          from: { container: 'equip', slot: 'weapon' },
          to: { container: 'bag', index: 0 },
        },
        inventory.revision,
      );
      const first = await kit.service.execute(userId, command);
      expect(first.result).toBe('applied');
      const firstInventory = first.aggregates.inventory!.state as InventoryState;
      expect(firstInventory.bag[0]?.token).toEqual(sword);
      const ledger = await kit.db.select().from(itemLedger).where(eq(itemLedger.heroId, heroId));
      const journal = await kit.db
        .select()
        .from(commandJournal)
        .where(eq(commandJournal.heroId, heroId));
      const replay = await kit.service.execute(userId, command);
      expect(replay).toMatchObject({ result: 'applied', replayed: true, events: first.events });
      expect(replay.aggregates.inventory).toEqual(first.aggregates.inventory);
      expect(
        await kit.db.select().from(commandJournal).where(eq(commandJournal.heroId, heroId)),
      ).toEqual(journal);
      expect(await kit.db.select().from(itemLedger).where(eq(itemLedger.heroId, heroId))).toEqual(
        ledger,
      );
    });
    it('REQ-SAVE-18 diagnoses a malformed journal event envelope before replay', async () => {
      const { userId, heroId } = await kit.newPlayer();
      const { aggregates } = await kit.service.snapshot(userId, heroId);
      const command = envelope(
        heroId,
        'MOVE_ITEM',
        {
          from: { container: 'bag', index: 0 },
          to: { container: 'bag', index: 1 },
        },
        aggregates.inventory!.revision,
      );
      await kit.service.execute(userId, command);
      const row = eq(commandJournal.commandId, command.commandId);
      const [stored] = await kit.db
        .update(commandJournal)
        .set({ events: [{ type: 'MISSING_PAYLOAD' }] })
        .where(row)
        .returning();
      const before = await kit.service.snapshot(userId, heroId);
      await expect(kit.service.execute(userId, command)).rejects.toMatchObject({
        code: 'SAVE_DOCUMENT_INVALID',
      });
      expect(await kit.db.select().from(commandJournal).where(row)).toEqual([stored]);
      expect((await kit.service.snapshot(userId, heroId)).aggregates).toEqual(before.aggregates);
    });
  },
);
