import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, inject, it, vi } from 'vitest';
import { emptyInventoryState, mintItem } from '@hexoflat/engine/inventory/inventory-state';
import type { InventoryState } from '@hexoflat/engine/inventory/inventory-state';
import type * as ContentMap from '@hexoflat/engine/content/content-map';
import { commandJournal, heroAggregates } from '../db/schema';
import { createTestKit, envelope, type TestKit } from './player-test-kit';

vi.mock('@hexoflat/engine/content/content-map', async (importOriginal) => {
  const original = await importOriginal<typeof ContentMap>();
  const { contentWithTwoSides } = await import('@hexoflat/engine/world/two-sided-test-setup');
  return { ...original, CONTENT: contentWithTwoSides(original.CONTENT) };
});

const FEATHER = 'test-feather';
const REFUSED = [
  'hero',
  'tree',
  'boulder',
  'camping-entrance',
  'cave-entrance',
  'cave-exit',
  'hero-portal-endpoint',
  'stash-chest',
  'hand',
  'ghost',
];

describe.skipIf(!inject('dbAvailable'))('REQ-TM-075 inventory admission (real Postgres)', () => {
  let kit: TestKit;
  beforeAll(() => {
    kit = createTestKit();
  });
  afterAll(async () => {
    await kit.close();
  });

  const inventoryRow = (heroId: string) =>
    and(eq(heroAggregates.heroId, heroId), eq(heroAggregates.kind, 'inventory'));
  const savedInventory = async (heroId: string) => {
    const [row] = await kit.db.select().from(heroAggregates).where(inventoryRow(heroId));
    return row;
  };
  const journalSize = async (heroId: string) =>
    (await kit.db.select().from(commandJournal).where(eq(commandJournal.heroId, heroId))).length;
  const bagOf = (state: unknown) =>
    (state as InventoryState).bag.flatMap((cell) => (cell ? [[cell.key, cell.amount]] : []));

  async function playerWithFeathers() {
    const player = await kit.newPlayer();
    const grant = envelope(player.heroId, 'DEV_GRANT_ITEM', { key: FEATHER, amount: 3 }, 0);
    expect((await kit.service.execute(player.userId, grant)).result).toBe('applied');
    return player;
  }

  it('REQ-TM-075 REQ-TM-079 an item that only the content names is stored, restored and used', async () => {
    const { userId, heroId } = await playerWithFeathers();
    const reader = createTestKit();

    const restored = await reader.service.snapshot(userId, heroId).finally(() => reader.close());
    expect(bagOf(restored.aggregates.inventory!.state)).toEqual([[FEATHER, 3]]);
    const use = envelope(heroId, 'DEV_CONSUME_ITEM', { key: FEATHER, amount: 1 }, 1);

    expect((await kit.service.execute(userId, use)).result).toBe('applied');
    expect(bagOf((await savedInventory(heroId)).state)).toEqual([[FEATHER, 2]]);
  });

  it.each(REFUSED)('REQ-TM-081 REQ-TM-082 a grant of "%s" changes no stored row', async (key) => {
    const { userId, heroId } = await playerWithFeathers();
    const before = { row: await savedInventory(heroId), journal: await journalSize(heroId) };

    const grant = envelope(heroId, 'DEV_GRANT_ITEM', { key, amount: 1 }, 1);
    await expect(kit.service.execute(userId, grant)).rejects.toMatchObject({
      code: 'INVALID_COMMAND',
    });

    expect({ row: await savedInventory(heroId), journal: await journalSize(heroId) }).toEqual(
      before,
    );
  });

  it('REQ-TM-083 a stored tree in the bag is a damaged save and the row stays', async () => {
    const { userId, heroId } = await kit.newPlayer();
    const state = emptyInventoryState(heroId);
    state.bag[0] = mintItem(state, 'tree', 1);
    await kit.db.update(heroAggregates).set({ state }).where(inventoryRow(heroId));
    const before = await savedInventory(heroId);

    await expect(kit.service.snapshot(userId, heroId)).rejects.toMatchObject({
      code: 'SAVE_DOCUMENT_INVALID',
    });

    expect(await savedInventory(heroId)).toEqual(before);
  });
});
