import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { setSpriteFallbackLog } from '@hexoflat/engine';
import { validateContent } from '@hexoflat/engine/content/validate-content';
import { FastifyAdapter, NestFastifyApplication } from '@nestjs/platform-fastify';
import { NamespacedIoAdapter } from './socket-adapter';
import helmet from '@fastify/helmet';
import cookie from '@fastify/cookie';
import { AppModule } from './app.module';
import { corsOptions } from './cors';
import { assertE2eFixturesSafe } from './common/e2e-fixtures';

async function bootstrap() {
  assertE2eFixturesSafe();
  validateContent();
  if (process.env.NODE_ENV !== 'production') {
    const logger = new Logger('Sprites');
    setSpriteFallbackLog((message) => logger.warn(message));
  }
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    new FastifyAdapter({ bodyLimit: 8 * 1024 * 1024 }),
  );
  await app.register(helmet);
  await app.register(cookie);
  app.useWebSocketAdapter(new NamespacedIoAdapter(app));
  app.enableCors(corsOptions());
  const port = Number(process.env.PORT ?? 3000);
  await app.listen(port, '0.0.0.0');
}

void bootstrap();
