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

    async function migrateOnly({ heroId, expeditionId }: { heroId: string; expeditionId: string }) {
      await kit.db.transaction(async (tx) => {
        await tx.execute(
          sql`create temp table heroes (like public.heroes including all) on commit drop`,
        );
        await tx.execute(
          sql`insert into pg_temp.heroes select * from public.heroes where id = ${heroId}`,
        );
        await tx.execute(
          sql`create temp table expedition_blobs (like public.expedition_blobs including all) on commit drop`,
        );
        await tx.execute(
          sql`insert into pg_temp.expedition_blobs select * from public.expedition_blobs where expedition_id = ${expeditionId}`,
        );
        await tx.execute(sql.raw(readFileSync(PROFILE_MIGRATION, 'utf8')));
        await tx.execute(
          sql`update public.heroes set data = migrated.data from pg_temp.heroes migrated where public.heroes.id = migrated.id`,
        );
        await tx.execute(
          sql`delete from public.expedition_blobs stored where stored.expedition_id = ${expeditionId} and not exists (select 1 from pg_temp.expedition_blobs migrated where migrated.expedition_id = stored.expedition_id and migrated.key = stored.key)`,
        );
      });
    }

    async function blobKeysOf(expeditionId: string) {
      const blobs = await kit.db
        .select({ key: expeditionBlobs.key })
        .from(expeditionBlobs)
        .where(eq(expeditionBlobs.expeditionId, expeditionId));
      return blobs.map((blob) => blob.key).sort();
    }

    it('strips every progress field from heroes.data, keeps the origin, and drops the client progress blobs', async () => {
      const legacy = await legacyHero('heaven');

      await migrateOnly(legacy);

      const [row] = await kit.db.select().from(heroes).where(eq(heroes.id, legacy.heroId));
      expect(row.data).toEqual({ origin: 'heaven' });
      expect(await blobKeysOf(legacy.expeditionId)).toEqual(['nav', 'srv-index']);
    });

    it('leaves an old row without origin readable as Nowhere', async () => {
      const legacy = await legacyHero('nowhere');
      const { heroId } = legacy;
      await kit.db.update(heroes).set({ data: LEGACY_PROGRESS }).where(eq(heroes.id, heroId));

      await migrateOnly(legacy);

      const [row] = await kit.db.select().from(heroes).where(eq(heroes.id, heroId));
      expect(row.data).toEqual({});
      const [user] = await kit.db
        .select({ userId: heroes.userId })
        .from(heroes)
        .where(eq(heroes.id, heroId));
      expect(await kit.heroes.findByUserId(user.userId)).toMatchObject({ origin: 'nowhere' });
    });

    it('running the migration in a test leaves the documents and the hero of another expedition in place', async () => {
      const legacy = await legacyHero('heaven');
      const other = await legacyHero('earth');

      await migrateOnly(legacy);

      expect(await blobKeysOf(other.expeditionId)).toEqual([
        'hero-store',
        'nav',
        'progress',
        'srv-index',
      ]);
      const [row] = await kit.db.select().from(heroes).where(eq(heroes.id, other.heroId));
      expect(row.data).toEqual({ ...LEGACY_PROGRESS, origin: 'earth' });
    });
  },
);
