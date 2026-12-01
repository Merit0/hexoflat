import { readFileSync } from 'node:fs';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { expeditionBlobs, heroes } from '../db/schema';
import { ensureExpedition } from '../expedition/expedition-store';
import { createTestKit, type TestKit } from '../player/player-test-kit';

const PROFILE_MIGRATION = new URL('../../drizzle/0011_hero_profile_only.sql', import.meta.url);

const LEGACY_PROGRESS = {
  heroSteps: 12,
  currentHealth: 2,
  maxHealth: 3,
  kills: 4,
  heroLocation: { columnIndex: 3, rowIndex: 4 },
  attack: 1,
  defense: 1,
  currentEnergy: 100,
  maxEnergy: 100,
  imgPath: '',
};

describe.skipIf(!inject('dbAvailable'))(
  'P1b: migration to a profile-only hero (real Postgres)',
  () => {
    let kit: TestKit;
    beforeAll(() => {
      kit = createTestKit();
    });
    afterAll(async () => {
      await kit.close();
    });

    async function legacyHero(origin: string) {
      const { userId, heroId } = await kit.newPlayer();
      await kit.db
        .update(heroes)
        .set({ data: { ...LEGACY_PROGRESS, origin } })
        .where(eq(heroes.id, heroId));
      const expeditionId = await ensureExpedition(kit.db, userId, heroId);
      await kit.db.insert(expeditionBlobs).values([
        { expeditionId, key: 'nav', data: '{"locationKey":"camping"}' },
        { expeditionId, key: 'progress', data: '{"heroSteps":12}' },
        { expeditionId, key: 'hero-store', data: '{"extraShields":1}' },
        { expeditionId, key: 'srv-index', data: '{}' },
      ]);
      return { heroId, expeditionId };
    }

    it('strips every progress field from heroes.data, keeps the origin, and drops the client progress blobs', async () => {
      const { heroId, expeditionId } = await legacyHero('heaven');

      await kit.db.execute(sql.raw(readFileSync(PROFILE_MIGRATION, 'utf8')));

      const [row] = await kit.db.select().from(heroes).where(eq(heroes.id, heroId));
      expect(row.data).toEqual({ origin: 'heaven' });
      const blobs = await kit.db
        .select({ key: expeditionBlobs.key })
        .from(expeditionBlobs)
        .where(eq(expeditionBlobs.expeditionId, expeditionId));
      expect(blobs.map((blob) => blob.key).sort()).toEqual(['nav', 'srv-index']);
    });

    it('leaves an old row without origin readable as Nowhere', async () => {
      const { heroId } = await legacyHero('nowhere');
      await kit.db.update(heroes).set({ data: LEGACY_PROGRESS }).where(eq(heroes.id, heroId));

      await kit.db.execute(sql.raw(readFileSync(PROFILE_MIGRATION, 'utf8')));

      const [row] = await kit.db.select().from(heroes).where(eq(heroes.id, heroId));
      expect(row.data).toEqual({});
      const [user] = await kit.db
        .select({ userId: heroes.userId })
        .from(heroes)
        .where(eq(heroes.id, heroId));
      expect(await kit.heroes.findByUserId(user.userId)).toMatchObject({ origin: 'nowhere' });
    });
  },
);
