import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, inject, it, vi } from 'vitest';
import { AGGREGATES, type ProgressState } from '@hexoflat/engine';
import type { InventoryState } from '@hexoflat/engine/inventory/inventory-state';
import { HEXOBJECT_KEYS } from '@hexoflat/engine/registry/hexobjects-registry';
import { aggregateSnapshots, heroAggregates, users } from '../db/schema';
import { AdminToolError, heroHistory, rollbackAggregate, seedHero } from './admin-tools';
import { loadAggregates, loadAggregatesForUpdate, saveAggregate } from './aggregate-store';
import { createTestKit, envelope, type TestKit } from './player-test-kit';

const dbAvailable = inject('dbAvailable');

describe.skipIf(!dbAvailable)('admin tools (real Postgres)', () => {
  let kit: TestKit;
  beforeAll(() => {
    kit = createTestKit();
  });
  afterAll(async () => {
    await kit.close();
  });

  const coinsOf = async (userId: string, heroId: string) => {
    const snapshot = await kit.service.snapshot(userId, heroId);
    const state = snapshot.aggregates.inventory!.state as InventoryState;
    return [...state.bag, ...Object.values(state.equip), ...state.stash.cells]
      .filter((cell) => cell?.key === HEXOBJECT_KEYS.COINS)
      .reduce((sum, cell) => sum + (cell?.amount ?? 0), 0);
  };

  it('seeds a test hero with a kit through the ledgered server path', async () => {
    const login = `seed-${randomUUID()}`;
    const [user] = await kit.db
      .insert(users)
      .values({ username: login, password: 'x', name: 'Seeded' })
      .returning({ id: users.id });
    const result = await seedHero(kit.db, kit.heroes, kit.service, login, 'full');
    expect(result.granted).toHaveLength(5);
    expect(await coinsOf(user.id, result.heroId)).toBe(1000);
    const { ledger } = await heroHistory(kit.db, result.heroId);
    expect(ledger.every((row) => row.reason === 'dev')).toBe(true);
    expect(ledger).toHaveLength(5);
  });

  it('refuses an unknown login and refuses to run in production', async () => {
    await expect(seedHero(kit.db, kit.heroes, kit.service, 'nobody-here')).rejects.toBeInstanceOf(
      AdminToolError,
    );
    vi.stubEnv('NODE_ENV', 'production');
    try {
      await expect(seedHero(kit.db, kit.heroes, kit.service, 'x')).rejects.toThrow(/production/);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('shows the journal and the ledger of a hero in order', async () => {
    const { userId, heroId } = await kit.newPlayer();
    await kit.service.execute(userId, envelope(heroId, 'CLAIM_CAMP_CHEST', {}, 0));
    await kit.service.execute(userId, envelope(heroId, 'CLAIM_CAMP_CHEST', {}, 1));
    const { journal, ledger } = await heroHistory(kit.db, heroId);
    expect(journal.map((row) => row.result)).toEqual(['applied', 'rejected']);
    expect(ledger).toHaveLength(4);
  });

  it('REQ-SAVE-08 rolls inventory v6 back to a snapshot as a new revision', async () => {
    const { userId, heroId } = await kit.newPlayer();
    for (let revision = 0; revision < 53; revision += 1) {
      await kit.service.execute(
        userId,
        envelope(heroId, 'DEV_GRANT_ITEM', { key: HEXOBJECT_KEYS.COINS, amount: 1 }, revision),
      );
    }
    expect(await coinsOf(userId, heroId)).toBe(53);

    const dry = await rollbackAggregate(kit.db, heroId, 'inventory', 50, { confirm: false });
    expect(dry).toEqual({ kind: 'inventory', fromRevision: 53, toRevision: 50, newRevision: 54 });
    expect(await coinsOf(userId, heroId)).toBe(53);

    await rollbackAggregate(kit.db, heroId, 'inventory', 50, { confirm: true });
    expect(await coinsOf(userId, heroId)).toBe(50);
    const after = await kit.service.snapshot(userId, heroId);
    expect(after.aggregates.inventory!.revision).toBe(54);

    const kept = await kit.db
      .select()
      .from(aggregateSnapshots)
      .where(eq(aggregateSnapshots.heroId, heroId));
    const current = AGGREGATES.inventory.schemaVersion;
    expect(kept.map((row) => [row.revision, row.reason, row.schemaVersion]).sort()).toEqual([
      [50, 'periodic', current],
      [53, 'rollback', current],
    ]);

    const next = await kit.service.execute(
      userId,
      envelope(heroId, 'DEV_GRANT_ITEM', { key: HEXOBJECT_KEYS.COINS, amount: 1 }, 54),
    );
    expect(next.result).toBe('applied');
  });

  it('refuses a rollback to a revision that has no snapshot', async () => {
    const { heroId } = await kit.newPlayer();
    await expect(
      rollbackAggregate(kit.db, heroId, 'inventory', 7, { confirm: true }),
    ).rejects.toThrow(/No snapshot/);
  });

  const storedProgress = async (heroId: string) => {
    const [row] = await kit.db
      .select()
      .from(heroAggregates)
      .where(and(eq(heroAggregates.heroId, heroId), eq(heroAggregates.kind, 'progress')));
    return row;
  };

  const addSnapshot = async (
    heroId: string,
    state: unknown,
    revision: number,
    schemaVersion: number | null,
  ) =>
    kit.db
      .insert(aggregateSnapshots)
      .values({ heroId, kind: 'progress', revision, schemaVersion, state, reason: 'periodic' });

  it('REQ-SAVE-08 persists, reads and re-saves inventory v6 and progress v17', async () => {
    const { userId, heroId } = await kit.newPlayer();
    await kit.service.execute(userId, envelope(heroId, 'CLAIM_CAMP_CHEST', {}, 0));
    const stored = () =>
      kit.db.select().from(heroAggregates).where(eq(heroAggregates.heroId, heroId));
    const before = await stored();
    expect(
      Object.fromEntries(before.map(({ kind, schemaVersion }) => [kind, schemaVersion])),
    ).toEqual({
      inventory: 6,
      progress: 17,
    });
    await kit.db.transaction(async (tx) => {
      const { inventory, progress } = await loadAggregatesForUpdate(tx, heroId, [
        'progress',
        'inventory',
      ]);
      await saveAggregate(tx, heroId, 'inventory', inventory!.revision, {
        ...inventory!.state,
        revision: inventory!.revision + 1,
      });
      await saveAggregate(tx, heroId, 'progress', progress!.revision, progress!.state);
    });
    for (const row of await stored()) {
      const original = before.find(({ kind }) => kind === row.kind)!;
      const revision = original.revision + 1;
      expect(row).toMatchObject({
        schemaVersion: original.schemaVersion,
        contentVersion: original.contentVersion,
        revision,
        serverState: original.serverState,
      });
      expect(row.state).toEqual(
        row.kind === 'inventory'
          ? { ...(original.state as InventoryState), revision }
          : original.state,
      );
    }
    const loaded = await loadAggregates(kit.db, heroId);
    expect(loaded.inventory!.state.revision).toBe(loaded.inventory!.revision);
    expect(loaded.progress!.state).toEqual(before.find(({ kind }) => kind === 'progress')!.state);
  });

  it('REQ-SAVE-08 restores a progress v17 snapshot and keeps the previous revision', async () => {
    const { heroId } = await kit.newPlayer();
    const before = await storedProgress(heroId);
    const state = { ...(before.state as ProgressState), steps: 41 };
    await addSnapshot(heroId, state, 1000, 17);
    await rollbackAggregate(kit.db, heroId, 'progress', 1000, { confirm: true });

    const row = await storedProgress(heroId);
    expect(row).toMatchObject({ schemaVersion: 17, revision: before.revision + 1, state });
    expect((await loadAggregates(kit.db, heroId)).progress!.state).toEqual(state);
    await rollbackAggregate(kit.db, heroId, 'progress', before.revision, { confirm: true });
    expect((await storedProgress(heroId)).state).toEqual(before.state);
  });

  it.each([
    [16, 'SAVE_FORMAT_UNSUPPORTED'],
    [18, 'SAVE_FORMAT_UNSUPPORTED'],
    [null, 'SAVE_FORMAT_UNSUPPORTED'],
    [17, 'SAVE_DOCUMENT_INVALID'],
  ] as const)(
    'REQ-SAVE-11 rejects an unusable rollback snapshot (version %s)',
    async (version, code) => {
      const { heroId } = await kit.newPlayer();
      const before = await storedProgress(heroId);
      await addSnapshot(heroId, { ...(before.state as ProgressState), steps: -1 }, 1000, version);
      for (const confirm of [false, true]) {
        await expect(
          rollbackAggregate(kit.db, heroId, 'progress', 1000, { confirm }),
        ).rejects.toMatchObject({ code });
      }
      expect(await storedProgress(heroId)).toEqual(before);
      const snapshots = await kit.db
        .select()
        .from(aggregateSnapshots)
        .where(eq(aggregateSnapshots.heroId, heroId));
      expect(snapshots.map(({ revision, reason }) => [revision, reason])).toEqual([
        [1000, 'periodic'],
      ]);
    },
  );
});
