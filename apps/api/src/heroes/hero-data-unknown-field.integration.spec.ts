import { randomUUID } from 'node:crypto';
import { Logger } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, inject, it, vi } from 'vitest';
import { heroes, users } from '../db/schema';
import { createTestKit, type TestKit } from '../player/player-test-kit';

const dbAvailable = inject('dbAvailable');

describe.skipIf(!dbAvailable)('D8, DA6: heroes.data read path (real Postgres)', () => {
  let kit: TestKit;
  beforeAll(() => {
    kit = createTestKit();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });
  afterAll(async () => {
    await kit.close();
  });

  async function storedData(heroId: string): Promise<Record<string, unknown>> {
    const [row] = await kit.db.select().from(heroes).where(eq(heroes.id, heroId));
    return row.data as Record<string, unknown>;
  }

  async function heroWith(
    change: (data: Record<string, unknown>) => Record<string, unknown>,
  ): Promise<{ userId: string; heroId: string }> {
    const [user] = await kit.db
      .insert(users)
      .values({ username: `d8-${randomUUID()}`, password: 'x', name: 'D8' })
      .returning({ id: users.id });
    const hero = await kit.heroes.findOrCreateByUserId(user.id);
    await kit.db
      .update(heroes)
      .set({ data: change(await storedData(hero.id)) })
      .where(eq(heroes.id, hero.id));
    return { userId: user.id, heroId: hero.id };
  }

  const withOrigin = (origin: string) => heroWith((data) => ({ ...data, origin }));
  const withoutOrigin = () =>
    heroWith((data) => {
      const rest = { ...data };
      delete rest.origin;
      return rest;
    });
  const withLegacyKey = () => heroWith((data) => ({ ...data, coins: 42 }));

  it('DA6-4: an old row without origin loads as Nowhere and the read does not change the row', async () => {
    const { userId, heroId } = await withoutOrigin();
    expect(await kit.heroes.findByUserId(userId)).toMatchObject({ origin: 'nowhere' });
    expect(await storedData(heroId)).not.toHaveProperty('origin');
  });

  it('DA6-5: a legacy unknown key is stripped on read with one dev log, and the hero loads', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const { userId, heroId } = await withLegacyKey();
    const hero = await kit.heroes.findByUserId(userId);
    expect(hero).toMatchObject({ id: heroId, currentHealth: 3, origin: 'nowhere' });
    expect(hero).not.toHaveProperty('coins');
    await kit.heroes.findOrCreateByUserId(userId);
    const mine = warn.mock.calls.filter(([message]) => String(message).includes(heroId));
    expect(mine).toEqual([[`Hero ${heroId} stores unknown fields, ignored: coins`]]);
  });

  it('DA6-5: the dev log is silent in production', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    vi.stubEnv('NODE_ENV', 'production');
    const { userId } = await withLegacyKey();
    await kit.heroes.findByUserId(userId);
    expect(warn).not.toHaveBeenCalled();
  });

  it('C8: a stored unknown dimension is rejected and logged with the hero id, never read as Nowhere', async () => {
    const errorLog = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    vi.stubEnv('NODE_ENV', 'production');
    const { userId, heroId } = await withOrigin('mars');
    const before = await storedData(heroId);
    await expect(kit.heroes.findByUserId(userId)).rejects.toMatchObject({
      code: 'HERO_DATA_INVALID',
    });
    expect(await storedData(heroId)).toEqual(before);
    const mine = errorLog.mock.calls.map(([message]) => String(message));
    expect(mine).toHaveLength(1);
    expect(mine[0]).toContain(heroId);
    expect(mine[0]).toContain('HERO_DATA_INVALID');
  });
});
