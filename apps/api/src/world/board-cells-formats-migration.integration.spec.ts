import { readFileSync } from 'node:fs';
import { and, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { expeditionBlobs } from '../db/schema';
import { ensureExpedition } from '../expedition/expedition-store';
import { createTestKit, type TestKit } from '../player/player-test-kit';

const MIGRATION = new URL('../../drizzle/0013_board_cells_formats.sql', import.meta.url);
const CELLS = { '1:1': { terrain: 'ground' } };
const CHEST = { id: 'cave-1:1:1', key: 'chest', at: { columnIndex: 1, rowIndex: 1 }, state: {} };
const EMPTY_WORLD = 'srv-world:00000000-0000-4000-8000-000000000011';
const EMPTY_STATIC = 'srv-world:00000000-0000-4000-8000-000000000012';
const TOKEN_WORLD = 'srv-world:00000000-0000-4000-8000-000000000013';
const TOKEN_STATIC = 'srv-world:00000000-0000-4000-8000-000000000014';

describe.skipIf(!inject('dbAvailable'))(
  'BOARD-EMPTY migration 0013 names the token-free board formats (real Postgres)',
  () => {
    let kit: TestKit;
    beforeAll(() => {
      kit = createTestKit();
    });
    afterAll(async () => {
      await kit.close();
    });

    async function storedExpedition(quest: object) {
      const { userId, heroId } = await kit.newPlayer();
      const expeditionId = await ensureExpedition(kit.db, userId, heroId);
      await kit.db.insert(expeditionBlobs).values([
        {
          expeditionId,
          key: EMPTY_WORLD,
          data: JSON.stringify({ format: 'board-field', board: { cells: CELLS } }),
        },
        {
          expeditionId,
          key: EMPTY_STATIC,
          data: JSON.stringify({
            format: 'static-board-field',
            board: { revealed: ['1:1'], cells: {} },
          }),
        },
        {
          expeditionId,
          key: TOKEN_WORLD,
          data: JSON.stringify({ format: 'board-field', board: { cells: CELLS, tokens: [CHEST] } }),
        },
        {
          expeditionId,
          key: TOKEN_STATIC,
          data: JSON.stringify({
            format: 'static-board-field',
            board: { revealed: [], tokens: [CHEST], removed: {}, cells: {} },
          }),
        },
        { expeditionId, key: 'srv-quest', data: JSON.stringify(quest) },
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

    it('BOARD-EMPTY token-free world boards get the cell formats', async () => {
      const expeditionId = await storedExpedition({
        version: 2,
        board: { board: { cells: CELLS } },
      });
      await migrateOnly(expeditionId);
      expect(await blobOf(expeditionId, EMPTY_WORLD)).toEqual({
        format: 'board-cells',
        board: { cells: CELLS },
      });
      expect(await blobOf(expeditionId, EMPTY_STATIC)).toEqual({
        format: 'static-board-cells',
        board: { revealed: ['1:1'], cells: {} },
      });
    });

    it('BOARD-EMPTY boards that still hold tokens keep their old format', async () => {
      const expeditionId = await storedExpedition({
        version: 2,
        board: { board: { cells: CELLS } },
      });
      await migrateOnly(expeditionId);
      expect(await blobOf(expeditionId, TOKEN_WORLD)).toMatchObject({ format: 'board-field' });
      expect(await blobOf(expeditionId, TOKEN_STATIC)).toMatchObject({
        format: 'static-board-field',
      });
    });

    it('BOARD-EMPTY a token-free Seeker document becomes version 3', async () => {
      const expeditionId = await storedExpedition({
        version: 2,
        board: { board: { cells: CELLS } },
      });
      await migrateOnly(expeditionId);
      expect(await blobOf(expeditionId, 'srv-quest')).toEqual({
        version: 3,
        board: { board: { cells: CELLS } },
      });
    });

    it('BOARD-EMPTY a Seeker document with tokens stays version 2', async () => {
      const quest = { version: 2, board: { board: { cells: CELLS, tokens: [CHEST] } } };
      const expeditionId = await storedExpedition(quest);
      await migrateOnly(expeditionId);
      expect(await blobOf(expeditionId, 'srv-quest')).toEqual(quest);
    });
  },
);
