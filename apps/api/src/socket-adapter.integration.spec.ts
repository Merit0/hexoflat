import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { io, type Socket as ClientSocket } from 'socket.io-client';
import { AppModule } from './app.module';
import { DB } from './db/db.module';
import { createTestKit, type TestKit } from './player/player-test-kit';
import { NamespacedIoAdapter, UNKNOWN_NAMESPACE_MESSAGE } from './socket-adapter';

const dbAvailable = inject('dbAvailable');

function connectError(socket: ClientSocket): Promise<Error> {
  return new Promise((resolve) => socket.once('connect_error', resolve));
}

describe.skipIf(!dbAvailable)('NamespacedIoAdapter (full AppModule + real Postgres)', () => {
  let kit: TestKit;
  let app: NestFastifyApplication;
  let jwt: JwtService;
  let url: string;
  const clients: ClientSocket[] = [];

  beforeAll(async () => {
    kit = createTestKit();
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(DB)
      .useValue(kit.db)
      .compile();
    app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
    app.useWebSocketAdapter(new NamespacedIoAdapter(app));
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

  function open(namespace: string, token: string | null): ClientSocket {
    const client = io(`${url}${namespace}`, {
      transports: ['websocket'],
      forceNew: true,
      reconnection: false,
      ...(token ? { auth: { token } } : {}),
    });
    clients.push(client);
    return client;
  }

  it('refuses a signed-in connection to the default namespace', async () => {
    const { userId } = await kit.newPlayer();
    const token = await jwt.signAsync({ sub: userId, tokenVersion: 0 });
    const client = open('/', token);
    const error = await connectError(client);
    expect(error.message).toBe(UNKNOWN_NAMESPACE_MESSAGE);
    expect(client.connected).toBe(false);
  });

  it('still serves the player namespace through the same adapter', async () => {
    const client = open('/player', null);
    const error = await connectError(client);
    expect(error.message).toMatch(/token/i);
  });
});
