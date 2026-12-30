import { campObjectSpots } from '@hexoflat/engine/content/boards/camp-object-spot';
import { drawnTokenId } from '@hexoflat/engine/world/token-ids';
import { clientWorldSnapshotSchema } from '@hexoflat/engine/world/server-world';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, inject, it, vi } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { Global, Module } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { IoAdapter } from '@nestjs/platform-socket.io';
import { io, type Socket as ClientSocket } from 'socket.io-client';
import type { ProgressState } from '@hexoflat/engine/aggregates/progress-state';
import { CONTENT_VERSION } from '@hexoflat/engine';
import { HEXOBJECT_KEYS } from '@hexoflat/engine/registry/hexobjects-registry';
import { JwtAuthModule } from '../auth/jwt-auth.module';
import { DB } from '../db/db.module';
import { commandJournal, expeditionBlobs, heroAggregates, heroes, itemLedger } from '../db/schema';
import {
  ensureExpedition,
  readServerDocument,
  writeServerDocument,
} from '../expedition/expedition-store';
import { deleteWorldDocuments, worldDocumentKey } from '../world/world-documents';
import { placeHeroIn } from '../world/world-test-support';
import { WorldService } from '../world/world.service';
import { PlayerModule } from './player.module';
import { createTestKit, envelope, type TestKit } from './player-test-kit';

const dbAvailable = inject('dbAvailable');

const CAMP_TREES = 23;
const campPortalOn = (boardId: string) => ({
  id: `${boardId}:7:4`,
  kind: 'homeland-gate',
  coordinates: { columnIndex: 7, rowIndex: 4 },
});

const stashChestOn = (boardId: string) => {
  const [coordinates] = campObjectSpots(HEXOBJECT_KEYS.STASH_CHEST);
  return { id: drawnTokenId(boardId, coordinates), kind: HEXOBJECT_KEYS.STASH_CHEST, coordinates };
};

function waitFor<T = unknown>(socket: ClientSocket, event: string): Promise<T> {
  return new Promise((resolve) => socket.once(event, (payload: T) => resolve(payload)));
}

interface Snapshot {
  heroId: string;
  aggregates: Record<string, { revision: number; state: unknown }>;
}
interface Result {
  commandId: string;
  result: string;
  code?: string;
  aggregates: Record<string, { revision: number }>;
}

describe.skipIf(!dbAvailable)('PlayerGateway (socket.io + real Postgres)', () => {
  let kit: TestKit;
  let app: NestFastifyApplication;
  let jwt: JwtService;
  let url: string;
  const clients: ClientSocket[] = [];

  beforeAll(async () => {
    kit = createTestKit();
    @Global()
    @Module({ providers: [{ provide: DB, useValue: kit.db }], exports: [DB] })
    class TestDbModule {}
    const moduleRef = await Test.createTestingModule({
      imports: [TestDbModule, JwtAuthModule, PlayerModule],
    }).compile();
    app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
    app.useWebSocketAdapter(new IoAdapter(app));
    await app.init();
    await app.listen(0);
    jwt = moduleRef.get(JwtService);
    const address = app.getHttpServer().address();
    url = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`;
  });

  afterAll(async () => {
    for (const client of clients) client.close();
    await app.close();
    await kit.close();
  });

  async function connect(userId: string, withToken = true): Promise<ClientSocket> {
    const token = await jwt.signAsync({ sub: userId, tokenVersion: 0 });
    const client = io(`${url}/player`, {
      transports: ['websocket'],
      forceNew: true,
      ...(withToken ? { auth: { token } } : {}),
    });
    clients.push(client);
    return client;
  }

  it('refuses a connection without a token', async () => {
    const client = await connect(randomUUID(), false);
    const error = await waitFor<Error>(client, 'connect_error');
    expect(error.message).toMatch(/token/i);
  });

  it('subscribes to the current hero, runs a command and answers with the new revision', async () => {
    const { userId } = await kit.newPlayer();
    const client = await connect(userId);
    await waitFor(client, 'connect');
    const snapshot = waitFor<Snapshot>(client, 'hero:snapshot');
    client.emit('hero:subscribe', {});
    const first = await snapshot;
    expect(Object.keys(first.aggregates).sort()).toEqual(['inventory', 'progress']);

    const result = waitFor<Result>(client, 'hero:result');
    client.emit('hero:command', envelope(first.heroId, 'CLAIM_CAMP_CHEST', {}, 0));
    const answer = await result;
    expect(answer.result).toBe('applied');
    expect(answer.aggregates.inventory.revision).toBe(1);
  });

  it('takes the hero over: the old connection is told and closed, its commands are refused', async () => {
    const { userId } = await kit.newPlayer();
    const first = await connect(userId);
    await waitFor(first, 'connect');
    const firstSnapshot = waitFor<Snapshot>(first, 'hero:snapshot');
    first.emit('hero:subscribe', {});
    const { heroId } = await firstSnapshot;

    const told = waitFor<{ code: string }>(first, 'hero:error');
    const closed = waitFor(first, 'disconnect');
    const second = await connect(userId);
    await waitFor(second, 'connect');
    const secondSnapshot = waitFor<Snapshot>(second, 'hero:snapshot');
    second.emit('hero:subscribe', { heroId });
    await secondSnapshot;

    expect(await told).toEqual({ code: 'SESSION_TAKEN_OVER' });
    await closed;

    const result = waitFor<Result>(second, 'hero:result');
    second.emit(
      'hero:command',
      envelope(heroId, 'DEV_GRANT_ITEM', { key: HEXOBJECT_KEYS.COINS, amount: 3 }, 0),
    );
    expect((await result).result).toBe('applied');
  });

  it('refuses a command before subscribing, for another hero, and past the rate limit', async () => {
    const mine = await kit.newPlayer();
    const other = await kit.newPlayer();
    const client = await connect(mine.userId);
    await waitFor(client, 'connect');

    const early = waitFor<{ code: string }>(client, 'hero:error');
    client.emit('hero:command', envelope(mine.heroId, 'CLAIM_CAMP_CHEST', {}, 0));
    expect((await early).code).toBe('SESSION_TAKEN_OVER');

    const snapshot = waitFor<Snapshot>(client, 'hero:snapshot');
    client.emit('hero:subscribe', {});
    await snapshot;

    const foreign = waitFor<{ code: string }>(client, 'hero:error');
    client.emit('hero:command', envelope(other.heroId, 'CLAIM_CAMP_CHEST', {}, 0));
    expect((await foreign).code).toBe('FORBIDDEN');

    const codes: string[] = [];
    client.on('hero:error', (payload: { code: string }) => codes.push(payload.code));
    for (let i = 0; i < 40; i += 1) {
      client.emit('hero:command', envelope(mine.heroId, 'SORT_STASH', {}, 0));
    }
    await new Promise<void>((resolve) => {
      const timer = setInterval(() => {
        if (codes.includes('RATE_LIMITED')) {
          clearInterval(timer);
          resolve();
        }
      }, 21);
    });
    expect(codes).toContain('RATE_LIMITED');
  });

  it('enters a world and takes a step over the socket, and the server map is the one the REST snapshot returns', async () => {
    const { userId } = await kit.newPlayer();
    const client = await connect(userId);
    await waitFor(client, 'connect');
    const snapshot = waitFor<Snapshot>(client, 'hero:snapshot');
    client.emit('hero:subscribe', {});
    const { heroId, aggregates } = await snapshot;

    const entered = waitFor<{ result: string; hero: { coordinates: unknown } }>(
      client,
      'world:result',
    );
    client.emit('world:command', {
      commandId: randomUUID(),
      heroId,
      aggregate: 'progress',
      expectedRevision: aggregates.progress.revision,
      command: { type: 'WORLD_ENTER', payload: { heroId, locationKey: 'camping' } },
    });
    const answer = await entered;
    expect(answer.result).toBe('applied');
    expect(answer.hero.coordinates).not.toBeNull();

    const bearer = await jwt.signAsync({ sub: userId, tokenVersion: 0 });
    const rest = await fetch(`${url}/player/world`, {
      headers: { Authorization: `Bearer ${bearer}` },
    });
    expect(rest.status).toBe(200);
    const snapshotBody = (await rest.json()) as Record<string, unknown>;
    const { serverNowMs, ...body } = snapshotBody;
    const map = clientWorldSnapshotSchema.parse(body);
    expect(typeof serverNowMs).toBe('number');
    expect(map.locationKey).toBe('camping');
    expect(map.tokens).toHaveLength(3 + CAMP_TREES);
    expect(map.tokens).toEqual(
      expect.arrayContaining([
        {
          ...campPortalOn(map.boardId),
          options: map.tools.map(({ id }) => ({ toolId: id, action: 'ENTER' })),
        },
        {
          ...stashChestOn(map.boardId),
          options: map.tools.map(({ id }) => ({ toolId: id, action: 'OPEN' })),
        },
        { id: heroId, kind: 'hero', coordinates: answer.hero.coordinates, options: [] },
      ]),
    );
  });

  it('REQ-JR-03 reconnecting on a surface board preserves the hero presence and revisions', async () => {
    const { userId, heroId } = await kit.newPlayer();
    const first = await connect(userId);
    await waitFor(first, 'connect');
    const initial = waitFor<Snapshot>(first, 'hero:snapshot');
    first.emit('hero:subscribe', { heroId });
    const { aggregates } = await initial;
    const entered = waitFor<Result>(first, 'world:result');
    first.emit('world:command', {
      commandId: randomUUID(),
      heroId,
      aggregate: 'progress',
      expectedRevision: aggregates.progress.revision,
      command: { type: 'WORLD_ENTER', payload: { heroId, locationKey: 'camping' } },
    });
    expect(await entered).toMatchObject({ result: 'applied' });
    const before = await kit.service.snapshot(userId, heroId);
    first.close();

    const second = await connect(userId);
    await waitFor(second, 'connect');
    const resumed = waitFor<Snapshot>(second, 'hero:snapshot');
    second.emit('hero:subscribe', { heroId });

    expect(await resumed).toMatchObject({ heroId, aggregates: before.aggregates });
    second.close();
  });

  it.each(['missing', 'stale'] as const)(
    'REQ-JR-03 a hero whose saved delve level is %s enters the camp with a world snapshot',
    async (loss) => {
      const { userId, heroId } = await kit.newPlayer();
      const expeditionId = await ensureExpedition(kit.db, userId, heroId);
      const world = app.get(WorldService);
      await placeHeroIn(world, userId, heroId, 'cave');
      const { presence: held } = (await kit.service.snapshot(userId, heroId)).aggregates.progress!
        .state as ProgressState;
      expect(held).toMatchObject({ locationKey: 'cave' });
      const lost = held!.mapId;
      await kit.db.transaction(async (tx) => {
        if (loss === 'missing') return deleteWorldDocuments(tx, expeditionId, [lost]);
        const raw = await readServerDocument(tx, expeditionId, worldDocumentKey(lost));
        const document = {
          ...(JSON.parse(raw!) as object),
          contentVersion: CONTENT_VERSION - 1,
        };
        await writeServerDocument(
          tx,
          expeditionId,
          worldDocumentKey(lost),
          JSON.stringify(document),
        );
      });
      expect(await world.snapshot(userId, heroId)).toBeNull();

      const client = await connect(userId);
      await waitFor(client, 'connect');
      const entered = waitFor<Snapshot>(client, 'hero:snapshot');
      client.emit('hero:subscribe', { heroId });
      const state = (await entered).aggregates.progress.state as ProgressState;
      client.close();

      expect(state.presence).toMatchObject({ locationKey: 'camping' });
      const mapId = state.presence!.mapId;
      const { serverNowMs, ...body } = (await world.snapshot(userId, heroId)) as Record<
        string,
        unknown
      >;
      const camp = clientWorldSnapshotSchema.parse(body);
      expect(typeof serverNowMs).toBe('number');
      expect(camp).toMatchObject({ locationKey: 'camping', boardId: mapId });
      expect(camp.tokens).toHaveLength(3 + CAMP_TREES);
      expect(camp.tokens).toEqual(
        expect.arrayContaining([
          expect.objectContaining(campPortalOn(mapId)),
          expect.objectContaining(stashChestOn(mapId)),
          expect.objectContaining({ kind: 'hero', coordinates: state.presence!.coordinates }),
        ]),
      );
      expect(await readServerDocument(kit.db, expeditionId, worldDocumentKey(lost))).toBeNull();
      const index = await readServerDocument(kit.db, expeditionId, 'srv-index');
      expect(index).not.toContain(lost);
    },
  );

  it('REQ-SAVE-04 HTTP refuses old world shapes and diagnoses damage to a current document', async () => {
    const { userId, heroId } = await kit.newPlayer();
    const world = app.get(WorldService);
    const entered = await world.execute(userId, {
      commandId: randomUUID(),
      heroId,
      aggregate: 'progress',
      expectedRevision: 0,
      command: { type: 'WORLD_ENTER', payload: { heroId, locationKey: 'camping' } },
    });
    expect(entered.result).toBe('applied');
    const expeditionId = await ensureExpedition(kit.db, userId, heroId);
    const key = `srv-world:${entered.hero!.mapId}`;
    const current = JSON.parse((await readServerDocument(kit.db, expeditionId, key))!) as Record<
      string,
      unknown
    >;
    const bearer = await jwt.signAsync({ sub: userId, tokenVersion: 0 });

    for (const [document, status, code] of [
      [{ ...current, format: undefined, contentVersion: 1 }, 409, 'SAVE_FORMAT_UNSUPPORTED'],
      [{ ...current, format: 'static-board' }, 409, 'SAVE_FORMAT_UNSUPPORTED'],
      [{ ...current, format: 'static-board-field' }, 409, 'SAVE_FORMAT_UNSUPPORTED'],
      [{ ...current, format: 'unknown-board' }, 409, 'SAVE_FORMAT_UNSUPPORTED'],
      [{ ...current, board: {} }, 500, 'SAVE_DOCUMENT_INVALID'],
      [{ ...current, engagement: {} }, 500, 'SAVE_DOCUMENT_INVALID'],
      [
        { ...current, board: { ...(current.board as object), tokens: [{}] } },
        500,
        'SAVE_DOCUMENT_INVALID',
      ],
    ] as const) {
      const stored = JSON.stringify(document);
      await kit.db.transaction((tx) => writeServerDocument(tx, expeditionId, key, stored));
      const response = await fetch(`${url}/player/world`, {
        headers: { Authorization: `Bearer ${bearer}` },
      });
      expect(response.status).toBe(status);
      expect(await response.json()).toEqual({ code });
      expect(await readServerDocument(kit.db, expeditionId, key)).toBe(stored);
    }
  });

  it('REQ-BOARD-FMT-01 HTTP refuses a board-cells-v5 board and leaves the saved data unchanged', async () => {
    const { userId, heroId } = await kit.newPlayer();
    await placeHeroIn(app.get(WorldService), userId, heroId, 'cave');
    const { mapId } = (
      (await kit.service.snapshot(userId, heroId)).aggregates.progress!.state as ProgressState
    ).presence!;
    const expeditionId = await ensureExpedition(kit.db, userId, heroId);
    const key = worldDocumentKey(mapId);
    const current = JSON.parse((await readServerDocument(kit.db, expeditionId, key))!) as object;
    const old = JSON.stringify({ ...current, format: 'board-cells-v5' });
    await kit.db.transaction((tx) => writeServerDocument(tx, expeditionId, key, old));
    const savedRows = async () => [
      await kit.db
        .select()
        .from(expeditionBlobs)
        .where(eq(expeditionBlobs.expeditionId, expeditionId))
        .orderBy(expeditionBlobs.key),
      await kit.db
        .select()
        .from(heroAggregates)
        .where(eq(heroAggregates.heroId, heroId))
        .orderBy(heroAggregates.kind),
    ];
    const before = await savedRows();
    const bearer = await jwt.signAsync({ sub: userId, tokenVersion: 0 });

    const response = await fetch(`${url}/player/world`, {
      headers: { Authorization: `Bearer ${bearer}` },
    });

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ code: 'SAVE_FORMAT_UNSUPPORTED' });
    expect(await savedRows()).toEqual(before);
    expect(await readServerDocument(kit.db, expeditionId, key)).toBe(old);
  });

  it.each([
    ['inventory', 6, 409, 'SAVE_FORMAT_UNSUPPORTED'],
    ['inventory', 9, 409, 'SAVE_FORMAT_UNSUPPORTED'],
    ['inventory', 8, 500, 'SAVE_DOCUMENT_INVALID'],
    ['progress', 22, 409, 'SAVE_FORMAT_UNSUPPORTED'],
    ['progress', 24, 409, 'SAVE_FORMAT_UNSUPPORTED'],
    ['progress', 23, 500, 'SAVE_DOCUMENT_INVALID'],
  ] as const)(
    'REQ-SAVE-12 HTTP and socket reject unusable %s v%s',
    async (kind, schemaVersion, status, code) => {
      const { userId, heroId } = await kit.newPlayer();
      const row = and(eq(heroAggregates.heroId, heroId), eq(heroAggregates.kind, kind));
      const [current] = await kit.db.select().from(heroAggregates).where(row);
      const state = status === 409 ? current.state : { broken: true };
      const [before] = await kit.db
        .update(heroAggregates)
        .set({ schemaVersion, state })
        .where(row)
        .returning();
      const bearer = await jwt.signAsync({ sub: userId, tokenVersion: 0 });
      const response = await fetch(`${url}/player/snapshot`, {
        headers: { Authorization: `Bearer ${bearer}` },
      });
      expect(response.status).toBe(status);
      expect(await response.json()).toEqual({ code });
      const client = await connect(userId);
      try {
        await waitFor(client, 'connect');
        const error = waitFor(client, 'hero:error');
        client.emit('hero:subscribe', {});
        expect(await error).toEqual({ code });
      } finally {
        client.close();
      }
      expect(await kit.db.select().from(heroAggregates).where(row)).toEqual([before]);
    },
  );

  it('REQ-SAVE-10 authenticated reset replaces unsupported rows and preserves revision history', async () => {
    const { userId, heroId } = await kit.newPlayer();
    const expeditionId = await ensureExpedition(kit.db, userId, heroId);
    await kit.db.transaction((tx) => writeServerDocument(tx, expeditionId, 'srv-index', '{}'));
    await kit.db
      .update(heroAggregates)
      .set({ state: { obsolete: true }, schemaVersion: 1, revision: 49, serverState: {} })
      .where(eq(heroAggregates.heroId, heroId));
    const bearer = await jwt.signAsync({ sub: userId, tokenVersion: 0 });
    const reset = (token?: string) =>
      fetch(`${url}/player/dev/reset`, {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
    expect((await reset()).status).toBe(401);
    vi.stubEnv('NODE_ENV', 'production');
    try {
      expect((await reset(bearer)).status).toBe(403);
      expect(await readServerDocument(kit.db, expeditionId, 'srv-index')).toBe('{}');
      await kit.db.update(heroes).set({ isSandbox: true }).where(eq(heroes.id, heroId));
      const response = await reset(bearer);
      expect(response.status).toBe(201);
      const snapshot = (await response.json()) as Snapshot;
      expect(snapshot).toMatchObject({
        heroId,
        aggregates: {
          inventory: { revision: 50, state: { revision: 50 } },
          progress: { revision: 50, state: { presence: null, steps: 0 } },
        },
      });
    } finally {
      vi.unstubAllEnvs();
    }
    expect(await readServerDocument(kit.db, expeditionId, 'srv-index')).toBeNull();
    const [resetRow] = await kit.db
      .select()
      .from(commandJournal)
      .where(
        and(eq(commandJournal.heroId, heroId), eq(commandJournal.commandType, 'DEV_RESET_HERO')),
      );
    expect(resetRow).toMatchObject({ result: 'applied', newRevision: 50, events: [] });
    expect(await kit.db.select().from(itemLedger).where(eq(itemLedger.heroId, heroId))).toEqual([]);
    const [row] = await kit.db
      .select()
      .from(heroAggregates)
      .where(and(eq(heroAggregates.heroId, heroId), eq(heroAggregates.kind, 'progress')));
    expect(row.schemaVersion).toBe(23);
    expect((row.serverState as { rngSeed?: string }).rngSeed).toMatch(/^[0-9a-f]{32}$/);
    const entered = await app.get(WorldService).execute(userId, {
      commandId: randomUUID(),
      heroId,
      aggregate: 'progress',
      expectedRevision: 50,
      command: { type: 'WORLD_ENTER', payload: { heroId, locationKey: 'camping' } },
    });
    expect(entered).toMatchObject({ result: 'applied', hero: { locationKey: 'camping' } });
  });

  it('REQ-SAVE-28 a commandId replays only in the service and for the command type that journaled it', async () => {
    const { userId } = await kit.newPlayer();
    const client = await connect(userId);
    await waitFor(client, 'connect');
    const snapshot = waitFor<Snapshot>(client, 'hero:snapshot');
    client.emit('hero:subscribe', {});
    const { heroId, aggregates } = await snapshot;
    const send = (channel: string, reply: string, body: Record<string, unknown>) => {
      const answer = Promise.race([
        waitFor<Record<string, unknown>>(client, reply).then((payload) => ({
          channel: reply,
          payload,
        })),
        waitFor<Record<string, unknown>>(client, 'hero:error').then((payload) => ({
          channel: 'hero:error',
          payload,
        })),
      ]);
      client.emit(channel, body);
      return answer;
    };
    const refused = (commandId: string) => ({
      channel: 'hero:error',
      payload: { code: 'FORBIDDEN', commandId },
    });

    const worldId = randomUUID();
    const entered = await send('world:command', 'world:result', {
      commandId: worldId,
      heroId,
      aggregate: 'progress',
      expectedRevision: aggregates.progress.revision,
      command: { type: 'WORLD_ENTER', payload: { heroId, locationKey: 'camping' } },
    });
    expect(entered.payload).toMatchObject({ result: 'applied' });
    const progressRevision = (entered.payload as unknown as Result).aggregates.progress.revision;
    const inventoryRevision = aggregates.inventory.revision;
    const heroCommand = (type: string, commandId: string) =>
      envelope(heroId, type, {}, inventoryRevision, { commandId });
    expect(
      await send('hero:command', 'hero:result', heroCommand('CLAIM_CAMP_CHEST', worldId)),
    ).toEqual(refused(worldId));

    const claimId = randomUUID();
    const claimed = await send(
      'hero:command',
      'hero:result',
      heroCommand('CLAIM_CAMP_CHEST', claimId),
    );
    expect(claimed.channel).toBe('hero:result');
    expect(
      await send('hero:command', 'hero:result', heroCommand('CLAIM_CAMP_CHEST', claimId)),
    ).toEqual({
      channel: 'hero:result',
      payload: expect.objectContaining({
        result: claimed.payload.result,
        events: claimed.payload.events,
        replayed: true,
      }) as unknown,
    });
    expect(await send('hero:command', 'hero:result', heroCommand('SORT_STASH', claimId))).toEqual(
      refused(claimId),
    );

    const world = (commandId: string) => ({
      commandId,
      heroId,
      aggregate: 'progress',
      expectedRevision: progressRevision,
      command: { type: 'WORLD_ENTER', payload: { heroId, locationKey: 'camping' } },
    });
    expect(await send('world:command', 'world:result', world(claimId))).toEqual(refused(claimId));
    expect(await send('world:command', 'world:result', world(worldId))).toEqual({
      channel: 'world:result',
      payload: expect.objectContaining({ result: 'applied', replayed: true }) as unknown,
    });
  });

  it('refuses a world command before subscribing', async () => {
    const mine = await kit.newPlayer();
    const client = await connect(mine.userId);
    await waitFor(client, 'connect');
    const error = waitFor<{ code: string }>(client, 'hero:error');
    client.emit('world:command', {
      commandId: randomUUID(),
      heroId: mine.heroId,
      aggregate: 'progress',
      expectedRevision: 0,
      command: { type: 'WORLD_ENTER', payload: { heroId: mine.heroId, locationKey: 'camping' } },
    });
    expect((await error).code).toBe('SESSION_TAKEN_OVER');
  });

  it('refuses to subscribe to a hero of another account', async () => {
    const mine = await kit.newPlayer();
    const other = await kit.newPlayer();
    const client = await connect(mine.userId);
    await waitFor(client, 'connect');
    const error = waitFor<{ code: string }>(client, 'hero:error');
    client.emit('hero:subscribe', { heroId: other.heroId });
    expect((await error).code).toBe('FORBIDDEN');
  });
});
