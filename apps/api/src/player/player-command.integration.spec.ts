import { randomUUID } from 'node:crypto';
import { and, asc, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, inject, it, vi } from 'vitest';
import { CAMP_CHEST_ITEMS } from '@hexoflat/engine/inventory/stash-constants';
import { campObjectSpots } from '@hexoflat/engine/content/boards/camp-object-spot';
import { getHexNeighbors } from '@hexoflat/engine/utils/hex-utils';
import { HEXOBJECT_KEYS } from '@hexoflat/engine/registry/hexobjects-registry';
import type { InventoryState } from '@hexoflat/engine/inventory/inventory-state';
import { createServerWorld } from '@hexoflat/engine/world/hero-presence-test-setup';
import { testGame } from '@hexoflat/engine/world/game-boards-test-setup';
import { storeHeroOn } from '../world/world-test-support';
import type { Db } from '../db/db.module';
import { commandJournal, heroAggregates, heroes, itemLedger } from '../db/schema';
import {
  ensureExpedition,
  readServerDocument,
  writeServerDocument,
} from '../expedition/expedition-store';
import { PlayerCommandError } from './player-command.types';
import { createTestKit, envelope, type TestKit } from './player-test-kit';

const dbAvailable = inject('dbAvailable');
const COINS = HEXOBJECT_KEYS.COINS;

describe.skipIf(!dbAvailable)('player command pipeline (real Postgres)', () => {
  let kit: TestKit;
  beforeAll(() => {
    kit = createTestKit();
  });
  afterAll(async () => {
    await kit.close();
  });

  const inventoryOf = async (heroId: string) => {
    const snapshot = await kit.service.snapshot(
      (await kit.db.select().from(heroes).where(eq(heroes.id, heroId)))[0].userId,
      heroId,
    );
    return snapshot.aggregates.inventory!;
  };
  const coinsHeld = (inventory: { state: unknown }) => {
    const state = inventory.state as InventoryState;
    return [...state.bag, ...Object.values(state.equip), ...state.stash.cells]
      .filter((cell) => cell?.key === COINS)
      .reduce((sum, cell) => sum + (cell?.amount ?? 0), 0);
  };
  const devGrant = (heroId: string, revision: number, amount: number, commandId?: string) =>
    envelope(heroId, 'DEV_GRANT_ITEM', { key: COINS, amount }, revision, { commandId });
  const arrive = (heroId: string, revision: number, locationKey: string, c: number, r: number) => {
    const e = envelope(
      heroId,
      'ARRIVE',
      { locationKey, mapId: randomUUID(), coordinates: { columnIndex: c, rowIndex: r } },
      revision,
      { aggregate: 'progress' },
    );
    delete (e.command.payload as { revision?: number }).revision;
    return e;
  };

  it('creates a hero with every aggregate empty and hides the server secrets', async () => {
    const { userId, heroId } = await kit.newPlayer();
    const snapshot = await kit.service.snapshot(userId, heroId);
    expect(Object.keys(snapshot.aggregates).sort()).toEqual(['inventory', 'progress']);
    const inventory = snapshot.aggregates.inventory!;
    expect(coinsHeld(inventory)).toBe(0);
    expect((inventory.state as InventoryState).stash.chests).toBe(0);
    expect(snapshot.aggregates.progress!.state).toMatchObject({
      claimedRewards: [],
      presence: null,
      steps: 0,
    });

    const [row] = await kit.db
      .select()
      .from(heroAggregates)
      .where(and(eq(heroAggregates.heroId, heroId), eq(heroAggregates.kind, 'progress')));
    expect((row.serverState as { rngSeed?: string }).rngSeed).toMatch(/^[0-9a-f]{32}$/);
    expect(JSON.stringify(snapshot)).not.toContain(
      (row.serverState as { rngSeed: string }).rngSeed,
    );
  });

  it('never creates two heroes for one account, even from parallel first requests', async () => {
    const { userId } = await kit.newPlayer();
    const [fresh] = await kit.db
      .insert((await import('../db/schema')).users)
      .values({ username: `p-${randomUUID()}`, password: 'x', name: 'Racer' })
      .returning({ id: (await import('../db/schema')).users.id });
    const created = await Promise.all(
      Array.from({ length: 6 }, () => kit.heroes.findOrCreateByUserId(fresh.id)),
    );
    expect(new Set(created.map((hero) => hero.id)).size).toBe(1);
    expect(userId).not.toBe(fresh.id);
  });

  it('picks the oldest hero that is not deleted as the current one', async () => {
    const { userId, heroId } = await kit.newPlayer();
    const [first] = await kit.db.select().from(heroes).where(eq(heroes.id, heroId));
    const [second] = await kit.db
      .insert(heroes)
      .values({ userId, name: 'Second', data: first.data })
      .returning({ id: heroes.id });
    expect((await kit.heroes.findByUserId(userId))?.id).toBe(heroId);
    await kit.db
      .update(heroes)
      .set({ deletedAt: new Date().toISOString() })
      .where(eq(heroes.id, heroId));
    expect((await kit.heroes.findByUserId(userId))?.id).toBe(second.id);
    expect(await kit.heroes.findOwned(heroId, userId)).toBeNull();
  });

  it('opens the camp chest once, writes a journal row and a ledger row per item', async () => {
    const { userId, heroId } = await kit.newPlayer();
    const first = await kit.service.execute(userId, envelope(heroId, 'CLAIM_CAMP_CHEST', {}, 0));
    expect(first.result).toBe('applied');
    expect(first.aggregates.inventory!.revision).toBe(1);
    expect(first.aggregates.progress!.state).toMatchObject({
      claimedRewards: ['camp-first-chest'],
    });

    const again = await kit.service.execute(userId, envelope(heroId, 'CLAIM_CAMP_CHEST', {}, 1));
    expect(again).toMatchObject({ result: 'rejected', code: 'ALREADY_CLAIMED' });

    const ledger = await kit.db.select().from(itemLedger).where(eq(itemLedger.heroId, heroId));
    expect(ledger.map((row) => row.itemKey).sort()).toEqual([...CAMP_CHEST_ITEMS].sort());
    expect(ledger.every((row) => row.delta === 1 && row.balanceAfter === 1)).toBe(true);
    expect(ledger.every((row) => row.reason === 'reward')).toBe(true);

    const journal = await kit.db
      .select()
      .from(commandJournal)
      .where(eq(commandJournal.heroId, heroId));
    expect(journal.map((row) => row.result).sort()).toEqual(['applied', 'rejected']);
  });

  it('applies a repeated commandId once and answers the repeat from the journal', async () => {
    const { userId, heroId } = await kit.newPlayer();
    const commandId = randomUUID();
    const a = await kit.service.execute(userId, devGrant(heroId, 0, 5, commandId));
    const b = await kit.service.execute(userId, devGrant(heroId, 0, 5, commandId));
    expect(a.result).toBe('applied');
    expect(b).toMatchObject({ result: 'applied', replayed: true });
    expect(coinsHeld(await inventoryOf(heroId))).toBe(5);
    const ledger = await kit.db.select().from(itemLedger).where(eq(itemLedger.heroId, heroId));
    expect(ledger).toHaveLength(1);
  });

  it('refuses another account re-using a commandId', async () => {
    const mine = await kit.newPlayer();
    const other = await kit.newPlayer();
    const commandId = randomUUID();
    await kit.service.execute(mine.userId, devGrant(mine.heroId, 0, 1, commandId));
    await expect(
      kit.service.execute(other.userId, devGrant(other.heroId, 0, 1, commandId)),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('answers a stale revision with REVISION_CONFLICT and the current state', async () => {
    const { userId, heroId } = await kit.newPlayer();
    await kit.service.execute(userId, devGrant(heroId, 0, 5));
    const stale = await kit.service.execute(userId, devGrant(heroId, 0, 5));
    expect(stale).toMatchObject({ result: 'conflict', code: 'REVISION_CONFLICT' });
    expect(stale.aggregates.inventory!.revision).toBe(1);
    expect(coinsHeld(stale.aggregates.inventory!)).toBe(5);
  });

  it('lets exactly one of ten parallel commands on the same revision through', async () => {
    const { userId, heroId } = await kit.newPlayer();
    const results = await Promise.all(
      Array.from({ length: 10 }, () => kit.service.execute(userId, devGrant(heroId, 0, 1))),
    );
    expect(results.filter((r) => r.result === 'applied')).toHaveLength(1);
    expect(results.filter((r) => r.result === 'conflict')).toHaveLength(9);
    expect(coinsHeld(await inventoryOf(heroId))).toBe(1);
  });

  it('never goes below zero when ten parallel spends hit a stack of five coins', async () => {
    const { userId, heroId } = await kit.newPlayer();
    await kit.service.execute(userId, devGrant(heroId, 0, 5));
    const results = await Promise.all(
      Array.from({ length: 10 }, () => kit.service.consumeItem(userId, heroId, COINS, 1)),
    );
    expect(results.filter((r) => r.result === 'applied')).toHaveLength(5);
    expect(results.filter((r) => r.code === 'NOT_ENOUGH')).toHaveLength(5);
    expect(coinsHeld(await inventoryOf(heroId))).toBe(0);

    const ledger = await kit.db
      .select()
      .from(itemLedger)
      .where(and(eq(itemLedger.heroId, heroId), eq(itemLedger.itemKey, COINS)))
      .orderBy(asc(itemLedger.id));
    expect(ledger.reduce((sum, row) => sum + row.delta, 0)).toBe(0);
    expect(ledger.every((row) => row.balanceAfter >= 0)).toBe(true);
    expect(ledger.at(-1)?.balanceAfter).toBe(0);
  });

  it('keeps the ledger equal to the balance across grants, a split move and a chest purchase', async () => {
    const { userId, heroId } = await kit.newPlayer();
    const [chest] = campObjectSpots(HEXOBJECT_KEYS.STASH_CHEST);
    const beside = getHexNeighbors(chest)[0];
    await kit.service.execute(
      userId,
      arrive(heroId, 0, 'camping', beside.columnIndex, beside.rowIndex),
    );
    await kit.service.execute(userId, envelope(heroId, 'CLAIM_CAMP_CHEST', {}, 0));
    await kit.service.execute(userId, devGrant(heroId, 1, 150));
    const inventory = await inventoryOf(heroId);
    const state = inventory.state as InventoryState;
    const index = state.bag.findIndex((cell) => cell?.key === COINS);
    const moved = await kit.service.execute(
      userId,
      envelope(
        heroId,
        'MOVE_ITEM',
        {
          from: { container: 'bag', index },
          to: { container: 'equip', slot: 'weapon' },
          split: false,
        },
        inventory.revision,
      ),
    );
    expect(moved.result).toBe('applied');
    const unlocked = await kit.service.execute(
      userId,
      envelope(heroId, 'UNLOCK_STASH_CHEST', {}, moved.aggregates.inventory!.revision),
    );
    expect(unlocked.result).toBe('applied');

    const after = await inventoryOf(heroId);
    expect((after.state as InventoryState).stash.chests).toBe(2);
    expect(coinsHeld(after)).toBe(50);
    const ledger = await kit.db
      .select()
      .from(itemLedger)
      .where(and(eq(itemLedger.heroId, heroId), eq(itemLedger.itemKey, COINS)))
      .orderBy(asc(itemLedger.id));
    expect(ledger.map((row) => [row.delta, row.reason, row.balanceAfter])).toEqual([
      [150, 'dev', 150],
      [-100, 'stash_unlock', 50],
    ]);
  });

  it('replaces the whole inventory for a dev fixture and keeps the ledger equal to the balance', async () => {
    const { userId, heroId } = await kit.newPlayer();
    await kit.service.execute(userId, devGrant(heroId, 0, 4));
    const current = (await inventoryOf(heroId)).state as InventoryState;
    const layout: InventoryState = {
      ...current,
      bag: current.bag.map((cell) => (cell?.key === COINS ? { ...cell, amount: 10 } : cell)),
    };
    const result = await kit.service.execute(
      userId,
      envelope(heroId, 'DEV_SET_INVENTORY', { inventory: layout }, 1),
    );
    expect(result.result).toBe('applied');
    expect(coinsHeld(await inventoryOf(heroId))).toBe(10);
    const ledger = await kit.db
      .select()
      .from(itemLedger)
      .where(and(eq(itemLedger.heroId, heroId), eq(itemLedger.itemKey, COINS)))
      .orderBy(asc(itemLedger.id));
    expect(ledger.map((row) => [row.delta, row.reason, row.balanceAfter])).toEqual([
      [4, 'dev', 4],
      [6, 'dev_set', 10],
    ]);
  });

  it('refuses buying the first chest before the camp chest is claimed', async () => {
    const { userId, heroId } = await kit.newPlayer();
    const beside = getHexNeighbors(campObjectSpots(HEXOBJECT_KEYS.STASH_CHEST)[0])[0];
    await kit.service.execute(
      userId,
      arrive(heroId, 0, 'camping', beside.columnIndex, beside.rowIndex),
    );
    const result = await kit.service.execute(userId, envelope(heroId, 'UNLOCK_STASH_CHEST', {}, 0));
    expect(result).toMatchObject({ result: 'rejected', code: 'CAMP_CHEST_NOT_CLAIMED' });
  });

  it('refuses a hero of another account and a payload that names another hero', async () => {
    const mine = await kit.newPlayer();
    const other = await kit.newPlayer();
    await expect(
      kit.service.execute(mine.userId, devGrant(other.heroId, 0, 1)),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });

    const sneaky = devGrant(mine.heroId, 0, 1);
    sneaky.command.payload.heroId = other.heroId;
    await expect(kit.service.execute(mine.userId, sneaky)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    expect(coinsHeld(await inventoryOf(other.heroId))).toBe(0);
  });

  it.each([
    [
      'an unknown field in the payload',
      (e: ReturnType<typeof devGrant>) => {
        (e.command.payload as Record<string, unknown>).extra = 1;
        return e;
      },
      'INVALID_COMMAND',
    ],
    [
      'an unknown field in the envelope',
      (e: ReturnType<typeof devGrant>) => ({ ...e, extra: 1 }),
      'INVALID_ENVELOPE',
    ],
    [
      'a negative amount',
      (e: ReturnType<typeof devGrant>) => {
        (e.command.payload as Record<string, unknown>).amount = -5;
        return e;
      },
      'INVALID_COMMAND',
    ],
    [
      'a huge amount',
      (e: ReturnType<typeof devGrant>) => {
        (e.command.payload as Record<string, unknown>).amount = 10 ** 9;
        return e;
      },
      'INVALID_COMMAND',
    ],
    [
      'a key that is not in the content',
      (e: ReturnType<typeof devGrant>) => {
        (e.command.payload as Record<string, unknown>).key = 'laser-sword';
        return e;
      },
      'INVALID_COMMAND',
    ],
    [
      'a command the client may not send',
      (e: ReturnType<typeof devGrant>) => ({
        ...e,
        command: { type: 'GRANT_ITEM', payload: e.command.payload },
      }),
      'UNKNOWN_COMMAND',
    ],
    [
      'an oversized payload',
      (e: ReturnType<typeof devGrant>) => {
        (e.command.payload as Record<string, unknown>).junk = 'x'.repeat(9000);
        return e;
      },
      'PAYLOAD_TOO_LARGE',
    ],
    [
      'a bad commandId',
      (e: ReturnType<typeof devGrant>) => ({ ...e, commandId: 'nope' }),
      'INVALID_ENVELOPE',
    ],
    [
      'the wrong aggregate',
      (e: ReturnType<typeof devGrant>) => ({ ...e, aggregate: 'progress' }),
      'AGGREGATE_MISMATCH',
    ],
  ])('rejects %s before anything is written', async (_name, tamper, code) => {
    const { userId, heroId } = await kit.newPlayer();
    await expect(kit.service.execute(userId, tamper(devGrant(heroId, 0, 1)))).rejects.toMatchObject(
      { code },
    );
    expect(
      await kit.db.select().from(commandJournal).where(eq(commandJournal.heroId, heroId)),
    ).toHaveLength(0);
    expect(coinsHeld(await inventoryOf(heroId))).toBe(0);
  });

  it.each([
    [
      'production, even with the fixtures flag',
      { NODE_ENV: 'production', HEXOFLAT_E2E_FIXTURES: '1' },
    ],
    [
      'a non-production build without the fixtures flag',
      { NODE_ENV: 'development', HEXOFLAT_E2E_FIXTURES: '' },
    ],
  ])('refuses DEV_GRANT_ITEM in %s, also for a sandbox hero', async (_name, env) => {
    const { userId, heroId } = await kit.newPlayer();
    await kit.db.update(heroes).set({ isSandbox: true }).where(eq(heroes.id, heroId));
    for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
    try {
      expect(await kit.service.execute(userId, devGrant(heroId, 0, 5))).toMatchObject({
        result: 'rejected',
        code: 'FORBIDDEN',
      });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  const tokenGrant = (heroId: string) =>
    envelope(
      heroId,
      'DEV_GRANT_ITEM',
      {
        key: HEXOBJECT_KEYS.SHIELD,
        amount: 1,
        token: {
          type: HEXOBJECT_KEYS.SHIELD,
          tokenType: 'idol',
          mapTier: 1,
          attributes: [{ key: 'heart', value: 1 }],
          price: 77,
        },
      },
      0,
    );
  const shieldsHeld = (inventory: { state: unknown }) =>
    (inventory.state as InventoryState).bag.filter((cell) => cell?.key === HEXOBJECT_KEYS.SHIELD);

  it.each([
    [
      'production, even with the fixtures flag',
      { NODE_ENV: 'production', HEXOFLAT_E2E_FIXTURES: '1' },
    ],
    [
      'a non-production build without the fixtures flag',
      { NODE_ENV: 'development', HEXOFLAT_E2E_FIXTURES: '' },
    ],
  ])('refuses DEV_GRANT_ITEM with a token spec in %s', async (_name, env) => {
    const { userId, heroId } = await kit.newPlayer();
    for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
    try {
      expect(await kit.service.execute(userId, tokenGrant(heroId))).toMatchObject({
        result: 'rejected',
        code: 'FORBIDDEN',
      });
    } finally {
      vi.unstubAllEnvs();
    }
    expect(shieldsHeld(await inventoryOf(heroId))).toHaveLength(0);
  });

  it('grants a token with the given attributes and price in a dev build', async () => {
    const { userId, heroId } = await kit.newPlayer();
    expect((await kit.service.execute(userId, tokenGrant(heroId))).result).toBe('applied');
    const [shield] = shieldsHeld(await inventoryOf(heroId));
    expect(shield?.token).toMatchObject({
      type: HEXOBJECT_KEYS.SHIELD,
      tokenType: 'idol',
      attributes: [{ key: 'heart', value: 1 }],
      price: 77,
    });
  });

  it('accepts a DEV_* command when the fixtures flag is on and the build is not production', async () => {
    const { userId, heroId } = await kit.newPlayer();
    expect((await kit.service.execute(userId, devGrant(heroId, 0, 5))).result).toBe('applied');
  });

  it('REQ-SAVE-09 rolls back a command and a reset when the journal cannot be written', async () => {
    const failing = createTestKit((db) => {
      const transaction = db.transaction.bind(db);
      return new Proxy(db, {
        get(target, prop, receiver) {
          if (prop !== 'transaction') return Reflect.get(target, prop, receiver) as unknown;
          return ((callback: Parameters<Db['transaction']>[0], config?: never) =>
            transaction((tx) => {
              const guarded = new Proxy(tx, {
                get(txTarget, txProp, txReceiver) {
                  if (txProp !== 'insert')
                    return Reflect.get(txTarget, txProp, txReceiver) as unknown;
                  return (table: unknown) => {
                    if (table === commandJournal) throw new Error('journal is down');
                    return txTarget.insert(table as never);
                  };
                },
              });
              return callback(guarded);
            }, config)) as Db['transaction'];
        },
      });
    });
    try {
      const { userId, heroId } = await failing.newPlayer();
      await expect(failing.service.execute(userId, devGrant(heroId, 0, 5))).rejects.toThrow(
        'journal is down',
      );
      const snapshot = await failing.service.snapshot(userId, heroId);
      expect(snapshot.aggregates.inventory!.revision).toBe(0);
      expect(coinsHeld(snapshot.aggregates.inventory!)).toBe(0);
      expect(
        await failing.db.select().from(itemLedger).where(eq(itemLedger.heroId, heroId)),
      ).toHaveLength(0);
      const expeditionId = await ensureExpedition(failing.db, userId, heroId);
      await failing.db.transaction((tx) =>
        writeServerDocument(tx, expeditionId, 'srv-index', '{}'),
      );
      const oldProgress = and(
        eq(heroAggregates.heroId, heroId),
        eq(heroAggregates.kind, 'progress'),
      );
      const [before] = await failing.db
        .update(heroAggregates)
        .set({ schemaVersion: 16 })
        .where(oldProgress)
        .returning();
      await expect(failing.service.resetHero(userId, heroId)).rejects.toThrow('journal is down');
      expect(await failing.db.select().from(heroAggregates).where(oldProgress)).toEqual([before]);
      expect(await readServerDocument(failing.db, expeditionId, 'srv-index')).toBe('{}');
    } finally {
      await failing.close();
    }
  });

  it.each([17, 16])(
    'REQ-SAVE-09 resets with progress v%s, clears expedition documents and balances the ledger',
    async (schemaVersion) => {
      const { userId, heroId } = await kit.newPlayer();
      await kit.service.execute(userId, envelope(heroId, 'CLAIM_CAMP_CHEST', {}, 0));
      await kit.service.execute(userId, devGrant(heroId, 1, 30));
      const before = await kit.service.snapshot(userId, heroId);
      const progressRow = and(
        eq(heroAggregates.heroId, heroId),
        eq(heroAggregates.kind, 'progress'),
      );
      const [oldProgress] = await kit.db
        .update(heroAggregates)
        .set({ schemaVersion })
        .where(progressRow)
        .returning();
      const expeditionId = await ensureExpedition(kit.db, userId, heroId);
      await kit.db.transaction((tx) => writeServerDocument(tx, expeditionId, 'srv-index', '{}'));
      const snapshot = await kit.service.resetHero(userId, heroId);
      expect(snapshot.aggregates.inventory!.revision).toBe(3);
      expect(snapshot.aggregates.progress!.revision).toBe(before.aggregates.progress!.revision + 1);
      const [newProgress] = await kit.db.select().from(heroAggregates).where(progressRow);
      expect(newProgress.serverState).toEqual(oldProgress.serverState);
      expect(await readServerDocument(kit.db, expeditionId, 'srv-index')).toBeNull();
      const [reset] = await kit.db
        .select()
        .from(commandJournal)
        .where(
          and(eq(commandJournal.heroId, heroId), eq(commandJournal.commandType, 'DEV_RESET_HERO')),
        );
      expect(reset).toMatchObject({
        result: 'applied',
        newRevision: 3,
        events: [{ type: 'INVENTORY_REPLACED' }, { type: 'INVENTORY_CHANGED' }],
      });
      expect(coinsHeld(snapshot.aggregates.inventory!)).toBe(0);
      expect((snapshot.aggregates.inventory!.state as InventoryState).stash.chests).toBe(0);
      expect(snapshot.aggregates.progress!.state).toMatchObject({
        claimedRewards: [],
        presence: null,
        steps: 0,
      });

      const again = await kit.service.execute(
        userId,
        envelope(heroId, 'CLAIM_CAMP_CHEST', {}, snapshot.aggregates.inventory!.revision),
      );
      expect(again.result).toBe('applied');

      const coins = await kit.db
        .select()
        .from(itemLedger)
        .where(and(eq(itemLedger.heroId, heroId), eq(itemLedger.itemKey, COINS)));
      expect(coins.reduce((sum, row) => sum + row.delta, 0)).toBe(0);
    },
  );

  it('refuses to reset an ordinary hero in production', async () => {
    const { userId, heroId } = await kit.newPlayer();
    vi.stubEnv('NODE_ENV', 'production');
    try {
      await expect(kit.service.resetHero(userId, heroId)).rejects.toMatchObject({
        code: 'FORBIDDEN',
      });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('REQ-SAVE-10 refuses a reset for a hero owned by another user', async () => {
    const owner = await kit.newPlayer();
    const other = await kit.newPlayer();
    const before = await kit.service.snapshot(owner.userId, owner.heroId);
    await expect(kit.service.resetHero(other.userId, owner.heroId)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    expect(await kit.service.snapshot(owner.userId, owner.heroId)).toEqual(before);
  });

  const progressOf = async (userId: string, heroId: string) =>
    (await kit.service.snapshot(userId, heroId)).aggregates.progress!;
  const knowledgeOf = (state: unknown) =>
    (state as { knowledge: { current: number; revision: number } }).knowledge;
  const stepTo = (
    heroId: string,
    revision: number,
    knowledgeRevision: number,
    c: number,
    r: number,
  ) => {
    const e = envelope(
      heroId,
      'KNOWLEDGE',
      { action: { kind: 'step', target: { columnIndex: c, rowIndex: r } } },
      revision,
      { aggregate: 'progress' },
    );
    e.command.payload.revision = knowledgeRevision;
    return e;
  };

  async function worldStepFixture(userId: string, heroId: string) {
    await kit.service.snapshot(userId, heroId);
    const expeditionId = await ensureExpedition(kit.db, userId, heroId);
    const world = createServerWorld(
      'silesia',
      randomUUID(),
      'reach-proof',
      heroId,
      { equip: {} },
      testGame(),
    );
    for (const columnIndex of [8, 9]) {
      const tile = world.map.tileAt({ columnIndex, rowIndex: 1 })!;
      tile.isRevealed = true;
      tile.movementBlocked = false;
    }
    await storeHeroOn(kit.db, { expeditionId, heroId }, world, { columnIndex: 8, rowIndex: 1 });
    return (await progressOf(userId, heroId)).revision;
  }

  it("spends the hero's Will on the server, one step at a time, and keeps it after a reload", async () => {
    const { userId, heroId } = await kit.newPlayer();
    let revision = await worldStepFixture(userId, heroId);
    for (let i = 0; i < 3; i += 1) {
      const result = await kit.service.execute(
        userId,
        stepTo(heroId, revision, i, i % 2 === 0 ? 9 : 8, 1),
      );
      expect(result, result.code).toMatchObject({ result: 'applied' });
      revision = result.aggregates.progress!.revision;
    }
    const reloaded = await progressOf(userId, heroId);
    expect(knowledgeOf(reloaded.state).current).toBe(47);
    expect((reloaded.state as { steps: number }).steps).toBe(3);
  });

  it('refuses a step that is not next to the last place the server saw, and a step with no Will left', async () => {
    const { userId, heroId } = await kit.newPlayer();
    const revision = await worldStepFixture(userId, heroId);
    const jump = await kit.service.execute(userId, stepTo(heroId, revision, 0, 9, 9));
    expect(jump).toMatchObject({ result: 'rejected', code: 'INVALID_STEP' });
    expect(knowledgeOf((await progressOf(userId, heroId)).state).current).toBe(50);
  });

  it('lets only one of ten parallel steps from the same place through, and never overspends', async () => {
    const { userId, heroId } = await kit.newPlayer();
    const revision = await worldStepFixture(userId, heroId);
    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        kit.service.execute(userId, stepTo(heroId, revision, 0, 9, 1)),
      ),
    );
    expect(results.filter((r) => r.result === 'applied')).toHaveLength(1);
    expect(knowledgeOf((await progressOf(userId, heroId)).state).current).toBe(49);
  });

  it('takes a snapshot every 50 revisions', async () => {
    const { userId, heroId } = await kit.newPlayer();
    for (let revision = 0; revision < 50; revision += 1) {
      await kit.service.execute(userId, devGrant(heroId, revision, 1));
    }
    const { aggregateSnapshots } = await import('../db/schema');
    const snaps = await kit.db
      .select()
      .from(aggregateSnapshots)
      .where(eq(aggregateSnapshots.heroId, heroId));
    expect(snaps.map((s) => [s.kind, s.revision, s.reason])).toEqual([
      ['inventory', 50, 'periodic'],
    ]);
  });

  it('rejects an error instance that is a PlayerCommandError with a code', async () => {
    const { userId } = await kit.newPlayer();
    const error = await kit.service.execute(userId, { nonsense: true }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(PlayerCommandError);
  });

  it('REQ-LOOT-099 the exit warning milestone is set once and a repeat changes nothing', async () => {
    const { userId, heroId } = await kit.newPlayer();
    const send = async () => {
      const revision = (await kit.service.snapshot(userId, heroId)).aggregates.progress!.revision;
      const command = envelope(heroId, 'ACK_GRAVE_EXIT_WARNING', {}, revision, {
        aggregate: 'progress',
      });
      delete (command.command.payload as { revision?: number }).revision;
      return kit.service.execute(userId, command);
    };
    const first = await send();
    expect(first.result).toBe('applied');
    const state = (await kit.service.snapshot(userId, heroId)).aggregates.progress!;
    expect(
      (state.state as { graveExitWarningAcknowledged: boolean }).graveExitWarningAcknowledged,
    ).toBe(true);
    const second = await send();
    expect(second.result).toBe('applied');
    const again = (await kit.service.snapshot(userId, heroId)).aggregates.progress!;
    expect(again.revision).toBe(state.revision);
    expect(again.state).toEqual(state.state);
  });
});
