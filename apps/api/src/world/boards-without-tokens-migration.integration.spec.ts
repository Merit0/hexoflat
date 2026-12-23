import { readFileSync } from 'node:fs';
import { and, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { expeditionBlobs } from '../db/schema';
import { ensureExpedition } from '../expedition/expedition-store';
import { createTestKit, type TestKit } from '../player/player-test-kit';

const MIGRATION = new URL('../../drizzle/0012_boards_without_tokens.sql', import.meta.url);
const WORLD_KEY = 'srv-world:00000000-0000-4000-8000-000000000001';
const STATIC_KEY = 'srv-world:00000000-0000-4000-8000-000000000002';
const CELLS = { '1:1': { terrain: 'ground' } };
const CHEST = { id: 'cave-1:1:1', key: 'chest', at: { columnIndex: 1, rowIndex: 1 }, state: {} };
const DOOR = {
  id: 'seeker-1:3:4',
  key: 'camping-entrance',
  at: { columnIndex: 3, rowIndex: 4 },
  state: {},
};

describe.skipIf(!inject('dbAvailable'))(
  'BOARD-EMPTY migration 0012 strips tokens from stored boards (real Postgres)',
  () => {
    let kit: TestKit;
    beforeAll(() => {
      kit = createTestKit();
    });
    afterAll(async () => {
      await kit.close();
    });

    async function storedExpedition() {
      const { userId, heroId } = await kit.newPlayer();
      const expeditionId = await ensureExpedition(kit.db, userId, heroId);
      await kit.db.insert(expeditionBlobs).values([
        {
          expeditionId,
          key: WORLD_KEY,
          data: JSON.stringify({ format: 'board-field', board: { cells: CELLS, tokens: [CHEST] } }),
        },
        {
          expeditionId,
          key: STATIC_KEY,
          data: JSON.stringify({
            format: 'static-board-field',
            board: { revealed: ['1:1'], tokens: [CHEST], removed: { a: 'tree' }, cells: {} },
          }),
        },
        {
          expeditionId,
          key: 'srv-quest',
          data: JSON.stringify({
            version: 2,
            board: { board: { cells: CELLS, tokens: [CHEST, DOOR] } },
          }),
        },
        { expeditionId, key: 'srv-index', data: '{"tokens":[1]}' },
      ]);
      return expeditionId;
    }

    async function migrateOnly(expeditionId: string) {
      await kit.db.transaction(async (tx) => {
        await tx.execute(
          sql`create temp table expedition_blobs (like public.expedition_blobs including all) on commit drop`,
        );
        await tx.execute(
          sql`insert into pg_temp.expedition_blobs select * from public.expedition_blobs where expedition_id = ${expeditionId}`,
        );
        await tx.execute(sql.raw(readFileSync(MIGRATION, 'utf8')));
        await tx.execute(
          sql`update public.expedition_blobs set data = migrated.data from pg_temp.expedition_blobs migrated where public.expedition_blobs.expedition_id = migrated.expedition_id and public.expedition_blobs.key = migrated.key`,
        );
      });
    }

    async function blobOf(expeditionId: string, key: string): Promise<unknown> {
      const [row] = await kit.db
        .select({ data: expeditionBlobs.data })
        .from(expeditionBlobs)
        .where(and(eq(expeditionBlobs.expeditionId, expeditionId), eq(expeditionBlobs.key, key)));
      return JSON.parse(row.data);
    }

    it('BOARD-EMPTY a generated world board keeps its cells and loses its tokens', async () => {
      const expeditionId = await storedExpedition();
      await migrateOnly(expeditionId);
      expect(await blobOf(expeditionId, WORLD_KEY)).toEqual({
        format: 'board-field',
        board: { cells: CELLS },
      });
    });

    it('BOARD-EMPTY a static board state keeps fog and cells and loses tokens and removed ids', async () => {
      const expeditionId = await storedExpedition();
      await migrateOnly(expeditionId);
      expect(await blobOf(expeditionId, STATIC_KEY)).toEqual({
        format: 'static-board-field',
        board: { revealed: ['1:1'], cells: {} },
      });
    });

    it('BOARD-EMPTY a Seeker board keeps its door cell as exit and loses its tokens', async () => {
      const expeditionId = await storedExpedition();
      await migrateOnly(expeditionId);
      expect(await blobOf(expeditionId, 'srv-quest')).toEqual({
        version: 2,
        board: { exit: { columnIndex: 3, rowIndex: 4 }, board: { cells: CELLS } },
      });
    });

    it('BOARD-EMPTY other documents stay as they are', async () => {
      const expeditionId = await storedExpedition();
      await migrateOnly(expeditionId);
      expect(await blobOf(expeditionId, 'srv-index')).toEqual({ tokens: [1] });
    });
  },
);
