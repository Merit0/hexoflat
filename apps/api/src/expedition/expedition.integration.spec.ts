import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, inject, it, vi } from 'vitest';
import { Global, Module } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { runBoardPipeline } from '@hexoflat/engine/boards/pipeline/run-board-pipeline';
import { delveProfileOf } from '@hexoflat/engine/content/delves/index';
import { delveLevelBoard, delveMapId } from '@hexoflat/engine/delves/delve-levels';
import { sha256Hex } from '@hexoflat/engine/utils/hash/sha256';
import {
  buildServerWorld,
  deserializeWorld,
  serializeWorld,
} from '@hexoflat/engine/world/server-world';
import { NO_GEAR } from '@hexoflat/engine/map/hero-fog-test-setup';
import { projectWorldForClient } from '@hexoflat/engine/world/client-projection';
import { serializeWorldDocument } from '@hexoflat/engine/world/static-board-document';
import { JwtAuthModule } from '../auth/jwt-auth.module';
import { corsOptions } from '../cors';
import { DB } from '../db/db.module';
import { expeditionBlobs, expeditionMembers, expeditions } from '../db/schema';
import { HERO_SESSIONS, type HeroSessions } from '../player/hero-sessions';
import { PlayerModule } from '../player/player.module';
import { createTestKit, type TestKit } from '../player/player-test-kit';
import { worldDocumentKey } from '../world/world-documents';
import { writeWorldIndex } from '../world/world-index';
import {
  MAX_BLOB_BYTES,
  ensureExpedition,
  loadBlobs,
  patchBlobs,
  readServerDocument,
  writeServerDocument,
} from './expedition-store';
import { cellAnchoredTokenIds } from '@hexoflat/engine/boards/token-ids';
import { testGame } from '@hexoflat/engine/world/game-boards-test-setup';

const dbAvailable = inject('dbAvailable');
const RETIRED_KEYS = [`map:${randomUUID()}`, `state:${randomUUID()}`, 'index', 'respawn'];
const RETIRED_HERO_KEYS = ['progress', 'hero-store'];
const RETIRE_MIGRATION = new URL(
  '../../drizzle/0007_retire_client_world_blobs.sql',
  import.meta.url,
);

describe.skipIf(!dbAvailable)('expedition storage (real Postgres)', () => {
  let kit: TestKit;
  let app: NestFastifyApplication;
  let jwt: JwtService;
  let sessions: HeroSessions;
  let url: string;

  beforeAll(async () => {
    kit = createTestKit();
    @Global()
    @Module({ providers: [{ provide: DB, useValue: kit.db }], exports: [DB] })
    class TestDbModule {}
    const moduleRef = await Test.createTestingModule({
      imports: [TestDbModule, JwtAuthModule, PlayerModule],
    }).compile();
    app = moduleRef.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter({ bodyLimit: 8 * 1024 * 1024 }),
    );
    app.enableCors({ ...corsOptions(), origin: 'http://localhost:5273' });
    await app.init();
    await app.listen(0);
    jwt = moduleRef.get(JwtService);
    sessions = moduleRef.get<HeroSessions>(HERO_SESSIONS);
    const address = app.getHttpServer().address();
    url = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`;
  });

  afterAll(async () => {
    await app.close();
    await kit.close();
  });

  it('gives a hero one active solo expedition, even from parallel first requests', async () => {
    const { userId, heroId } = await kit.newPlayer();
    const ids = await Promise.all(
      Array.from({ length: 6 }, () => ensureExpedition(kit.db, userId, heroId)),
    );
    expect(new Set(ids).size).toBe(1);
    const members = await kit.db
      .select()
      .from(expeditionMembers)
      .where(eq(expeditionMembers.heroId, heroId));
    expect(members).toHaveLength(1);
    const [expedition] = await kit.db.select().from(expeditions).where(eq(expeditions.id, ids[0]));
    expect(expedition).toMatchObject({ kind: 'world', status: 'active', hostUserId: userId });
    expect(expedition.seed).toMatch(/^[0-9a-f]{32}$/);
  });

  it('stores, replaces and removes documents and counts the revision', async () => {
    const { userId, heroId } = await kit.newPlayer();
    const id = await ensureExpedition(kit.db, userId, heroId);
    expect(await patchBlobs(kit.db, id, { nav: '{"k":1}' }, [])).toBe(1);
    expect(await patchBlobs(kit.db, id, { nav: '{"k":2}' }, [])).toBe(2);
    expect(await loadBlobs(kit.db, id)).toEqual({ nav: '{"k":2}' });
    expect(await patchBlobs(kit.db, id, {}, ['nav'])).toBe(3);
    expect(await loadBlobs(kit.db, id)).toEqual({});
  });

  it.each(RETIRED_HERO_KEYS)(
    'P1b: refuses to write or remove the retired hero progress document %s and writes nothing',
    async (key) => {
      const { userId, heroId } = await kit.newPlayer();
      const id = await ensureExpedition(kit.db, userId, heroId);
      await expect(patchBlobs(kit.db, id, { [key]: '{}', nav: '{}' }, [])).rejects.toMatchObject({
        code: 'BAD_KEY',
      });
      await expect(patchBlobs(kit.db, id, {}, [key])).rejects.toMatchObject({ code: 'BAD_KEY' });
      expect(await loadBlobs(kit.db, id)).toEqual({});
    },
  );

  it.each(RETIRED_KEYS)(
    'REQ-3: refuses to write or remove the retired document %s and writes nothing',
    async (key) => {
      const { userId, heroId } = await kit.newPlayer();
      const id = await ensureExpedition(kit.db, userId, heroId);
      await expect(patchBlobs(kit.db, id, { [key]: '{}', nav: '{}' }, [])).rejects.toMatchObject({
        code: 'BAD_KEY',
      });
      await expect(patchBlobs(kit.db, id, {}, [key])).rejects.toMatchObject({ code: 'BAD_KEY' });
      expect(await loadBlobs(kit.db, id)).toEqual({});
    },
  );

  it.each([
    ['a key that is not part of the world', { 'evil/../key': '{}' }, 'BAD_KEY'],
    ['a map key that is not a map id', { 'map:123': '{}' }, 'BAD_KEY'],
    ['a document that is not JSON', { nav: 'not json' }, 'BAD_JSON'],
    ['a document that is too large', { nav: `"${'x'.repeat(MAX_BLOB_BYTES)}"` }, 'BLOB_TOO_LARGE'],
  ])('refuses %s and writes nothing', async (_name, put, code) => {
    const { userId, heroId } = await kit.newPlayer();
    const id = await ensureExpedition(kit.db, userId, heroId);
    await expect(patchBlobs(kit.db, id, put, [])).rejects.toMatchObject({ code });
    expect(await loadBlobs(kit.db, id)).toEqual({});
  });

  async function expeditionWithRetiredRows() {
    const { userId, heroId } = await kit.newPlayer();
    const id = await ensureExpedition(kit.db, userId, heroId);
    await patchBlobs(kit.db, id, { nav: '{"k":1}' }, []);
    await kit.db
      .insert(expeditionBlobs)
      .values([
        ...RETIRED_KEYS.map((key) => ({ expeditionId: id, key, data: '{"old":true}' })),
        { expeditionId: id, key: 'srv-index', data: '{}' },
      ]);
    return id;
  }

  async function rowsOf(id: string) {
    const rows = await kit.db
      .select({ key: expeditionBlobs.key, data: expeditionBlobs.data })
      .from(expeditionBlobs)
      .where(eq(expeditionBlobs.expeditionId, id));
    return rows.sort((a, b) => a.key.localeCompare(b.key));
  }

  async function retiredOnlyIn(id: string) {
    return kit.db.transaction(async (tx) => {
      await tx.execute(
        sql`create temp table expedition_blobs (like public.expedition_blobs including all) on commit drop`,
      );
      await tx.execute(
        sql`insert into pg_temp.expedition_blobs select * from public.expedition_blobs where expedition_id = ${id}`,
      );
      await tx.execute(sql.raw(readFileSync(RETIRE_MIGRATION, 'utf8')));
      const { rows } = await tx.execute<{ key: string; data: string }>(
        sql`select key, data from pg_temp.expedition_blobs order by key`,
      );
      return rows.map(({ key, data }) => ({ key, data }));
    });
  }

  it('REQ-2: the migration deletes the retired documents and leaves the hero documents and the server maps untouched', async () => {
    const id = await expeditionWithRetiredRows();

    expect(await retiredOnlyIn(id)).toEqual([
      { key: 'nav', data: '{"k":1}' },
      { key: 'srv-index', data: '{}' },
    ]);
    expect((await rowsOf(id)).map((row) => row.key)).toEqual(
      [...RETIRED_KEYS, 'nav', 'srv-index'].sort((a, b) => a.localeCompare(b)),
    );
  });

  it('REQ-2: running the migration in a test leaves the battle documents of other expeditions in place', async () => {
    const id = await expeditionWithRetiredRows();
    const other = await kit.newPlayer();
    const otherId = await ensureExpedition(kit.db, other.userId, other.heroId);
    await kit.db
      .insert(expeditionBlobs)
      .values({ expeditionId: otherId, key: 'battle:b1', data: '{}' });

    await retiredOnlyIn(id);

    expect(await rowsOf(otherId)).toEqual([{ key: 'battle:b1', data: '{}' }]);
  });

  it('REQ-1: never gives the browser a retired document still left in the database', async () => {
    const id = await expeditionWithRetiredRows();

    expect(await loadBlobs(kit.db, id)).toEqual({ nav: '{"k":1}' });
  });

  it('returns persisted board diagnostics only to the owning dev account', async () => {
    const { userId, heroId } = await kit.newPlayer();
    const other = await kit.newPlayer();
    await ensureExpedition(kit.db, other.userId, other.heroId);
    const expeditionId = await ensureExpedition(kit.db, userId, heroId);
    const entrance = 'silesia.10-7';
    const mapId = delveMapId(heroId, entrance, 1, 1);
    const key = worldDocumentKey(mapId);
    const { recipe, params } = delveLevelBoard(delveProfileOf('silesia-cave-south'), 'cave');
    const seed = 'a6-diagnostics-private-fixture-6';
    const built = runBoardPipeline(recipe, { boardId: mapId, seed, params, game: testGame() });
    const hash = sha256Hex(JSON.stringify(cellAnchoredTokenIds(built.map.toJSON())));
    const held = buildServerWorld(
      { locationKey: 'cave', mapId, worldSeed: seed, recipe, heroId, sight: NO_GEAR },
      built,
    );
    const saved = serializeWorld(held);
    expect(
      serializeWorld(deserializeWorld(JSON.parse(JSON.stringify(saved)), 0, testGame()))
        .boardGeneration,
    ).toEqual(saved.boardGeneration);
    expect(projectWorldForClient(saved, 'PLAYER')).not.toHaveProperty('boardGeneration');
    const stored = serializeWorldDocument(held);
    const raw = JSON.stringify(stored);
    await kit.db.transaction(async (tx) => {
      await writeWorldIndex(tx, expeditionId, { surface: {}, delves: { [entrance]: [mapId] } });
      await writeServerDocument(tx, expeditionId, key, raw);
    });
    const endpoint = `${url}/player/dev/board-diagnostics/${mapId}`;
    const inspect = async (owner: string) => {
      const token = await jwt.signAsync({ sub: owner, tokenVersion: 0 });
      return fetch(endpoint, { headers: { Authorization: `Bearer ${token}` } });
    };
    try {
      vi.stubEnv('HEXOFLAT_DEV_BOARD_DIAGNOSTICS', undefined);
      expect((await inspect(userId)).status).toBe(404);
      vi.stubEnv('HEXOFLAT_DEV_BOARD_DIAGNOSTICS', '1');
      expect((await fetch(endpoint)).status).toBe(401);
      expect((await inspect(other.userId)).status).toBe(404);
      const response = await inspect(userId);
      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toBe('no-store');
      const content = await response.text();
      expect(content).not.toContain(seed);
      expect(content).not.toMatch(/"seed"|"reason"|"params"|"hiddenObject"/);
      expect(JSON.parse(content)).toMatchObject({
        mapId,
        status: 'AVAILABLE',
        generation: {
          hash,
          pipelineVersion: built.generation!.pipelineVersion,
          attempts: [
            { attempt: 0, outcome: 'rejected', check: 'required', code: 'REQUIRED_RULE_SHORT' },
            { attempt: 1, outcome: 'rejected', check: 'required', code: 'REQUIRED_RULE_SHORT' },
            { attempt: 2, outcome: 'accepted', fallback: false },
          ],
        },
      });
      expect(await readServerDocument(kit.db, expeditionId, key)).toBe(raw);
      await kit.db.transaction((tx) =>
        writeServerDocument(
          tx,
          expeditionId,
          key,
          JSON.stringify({ ...stored, boardGeneration: undefined }),
        ),
      );
      expect(await (await inspect(userId)).json()).toEqual({ mapId, status: 'UNAVAILABLE' });
      vi.stubEnv('NODE_ENV', 'production');
      expect((await inspect(userId)).status).toBe(404);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  describe('over HTTP', () => {
    async function call(userId: string, method: string, token: string | null, body?: unknown) {
      const bearer = await jwt.signAsync({ sub: userId, tokenVersion: 0 });
      return fetch(`${url}/expeditions/current`, {
        method,
        headers: {
          Authorization: `Bearer ${bearer}`,
          'Content-Type': 'application/json',
          ...(token ? { 'X-Player-Session': token } : {}),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    }

    it('answers the browser preflight for a save from the web origin, with the session header', async () => {
      const preflight = await fetch(`${url}/expeditions/current`, {
        method: 'OPTIONS',
        headers: {
          Origin: 'http://localhost:5273',
          'Access-Control-Request-Method': 'PATCH',
          'Access-Control-Request-Headers': 'authorization,content-type,x-player-session',
        },
      });
      expect(preflight.status).toBeLessThan(300);
      expect(preflight.headers.get('access-control-allow-methods')).toMatch(/PATCH/);
      expect(preflight.headers.get('access-control-allow-headers')?.toLowerCase()).toContain(
        'x-player-session',
      );
    });

    it('needs a login', async () => {
      expect((await fetch(`${url}/expeditions/current`)).status).toBe(401);
    });

    it('saves for the tab that owns the hero and loads everything back', async () => {
      const { userId, heroId } = await kit.newPlayer();
      const token = (sessions.claim(heroId, 'socket-1'), sessions.tokenOf(heroId)!);
      const saved = await call(userId, 'PATCH', token, {
        put: { nav: '{"locationKey":"camping"}' },
      });
      expect(saved.status).toBe(200);
      const loaded = (await (await call(userId, 'GET', null)).json()) as {
        blobs: Record<string, string>;
      };
      expect(loaded.blobs).toEqual({ nav: '{"locationKey":"camping"}' });
    });

    it('refuses a save without the session secret, and from a tab that was taken over', async () => {
      const { userId, heroId } = await kit.newPlayer();
      expect((await call(userId, 'PATCH', null, { put: { nav: '{}' } })).status).toBe(409);
      sessions.claim(heroId, 'old-tab');
      const oldToken = sessions.tokenOf(heroId)!;
      sessions.claim(heroId, 'new-tab');
      const taken = await call(userId, 'PATCH', oldToken, { put: { nav: '{}' } });
      expect(taken.status).toBe(409);
      expect(((await taken.json()) as { code: string }).code).toBe('SESSION_TAKEN_OVER');
      expect(
        (await call(userId, 'PATCH', sessions.tokenOf(heroId), { put: { nav: '{}' } })).status,
      ).toBe(200);
    });

    it('refuses a malformed body and an unknown key with a code', async () => {
      const { userId, heroId } = await kit.newPlayer();
      sessions.claim(heroId, 'tab');
      const token = sessions.tokenOf(heroId)!;
      expect((await call(userId, 'PATCH', token, { put: { nav: '{}' }, extra: 1 })).status).toBe(
        400,
      );
      const bad = await call(userId, 'PATCH', token, { put: { nope: '{}' } });
      expect(bad.status).toBe(400);
      expect(((await bad.json()) as { code: string }).code).toBe('BAD_KEY');
    });

    describe('removing documents', () => {
      async function savedPlayer() {
        const { userId, heroId } = await kit.newPlayer();
        sessions.claim(heroId, 'tab');
        const token = sessions.tokenOf(heroId)!;
        await call(userId, 'PATCH', token, { put: { nav: '{"k":1}' } });
        return { userId, token };
      }

      async function blobsOf(userId: string) {
        return (
          (await (await call(userId, 'GET', null)).json()) as {
            blobs: Record<string, string>;
          }
        ).blobs;
      }

      it('REQ-3: refuses to remove an unknown key with BAD_KEY and removes nothing', async () => {
        const { userId, token } = await savedPlayer();

        const refused = await call(userId, 'PATCH', token, { remove: ['index'] });

        expect(refused.status).toBe(400);
        expect(((await refused.json()) as { code: string }).code).toBe('BAD_KEY');
        expect(await blobsOf(userId)).toEqual({ nav: '{"k":1}' });
      });

      it('refuses a remove list longer than the allowed keys and removes nothing', async () => {
        const { userId, token } = await savedPlayer();

        const refused = await call(userId, 'PATCH', token, {
          remove: ['nav', 'nav'],
        });

        expect(refused.status).toBe(400);
        expect(((await refused.json()) as { code: string }).code).toBe('INVALID_COMMAND');
        expect(await blobsOf(userId)).toEqual({ nav: '{"k":1}' });
      });

      it('removes an allowed document', async () => {
        const { userId, token } = await savedPlayer();

        const removed = await call(userId, 'PATCH', token, { remove: ['nav'] });

        expect(removed.status).toBe(200);
        expect(await blobsOf(userId)).toEqual({});
      });
    });

    it('never shows another account the expedition of this one', async () => {
      const mine = await kit.newPlayer();
      const other = await kit.newPlayer();
      sessions.claim(mine.heroId, 'tab');
      await call(mine.userId, 'PATCH', sessions.tokenOf(mine.heroId), {
        put: { nav: '{"secret":1}' },
      });
      const seen = (await (await call(other.userId, 'GET', null)).json()) as {
        blobs: Record<string, string>;
      };
      expect(seen.blobs).toEqual({});
    });
  });

  it('forgets the world when the hero is reset for dev', async () => {
    const { userId, heroId } = await kit.newPlayer();
    const id = await ensureExpedition(kit.db, userId, heroId);
    await patchBlobs(kit.db, id, { nav: '{"x":1}' }, []);
    await kit.service.resetHero(userId, heroId);
    expect(await loadBlobs(kit.db, id)).toEqual({});
  });

  it('keeps the document row once per key', async () => {
    const { userId, heroId } = await kit.newPlayer();
    const id = await ensureExpedition(kit.db, userId, heroId);
    await Promise.all([
      patchBlobs(kit.db, id, { nav: '{"a":1}' }, []),
      patchBlobs(kit.db, id, { nav: '{"a":2}' }, []),
    ]);
    const rows = await kit.db
      .select()
      .from(expeditionBlobs)
      .where(eq(expeditionBlobs.expeditionId, id));
    expect(rows).toHaveLength(1);
  });
});
