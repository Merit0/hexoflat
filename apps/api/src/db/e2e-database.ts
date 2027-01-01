import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Client } from 'pg';

export const E2E_DATABASE = 'hexoflat_e2e';

const MIGRATIONS = fileURLToPath(new URL('../../drizzle', import.meta.url));
const LOCAL_HOSTS = ['localhost', '127.0.0.1'];
const RUN_LOCK = [20270102, 1];
const DATABASE_MISSING = '3D000';

type Environment = Record<string, string | undefined>;

function parseUrl(value: string): URL | undefined {
  try {
    return new URL(value);
  } catch {
    return undefined;
  }
}

function refuse(reason: string): never {
  throw new Error(
    `E2E database refused: ${reason}. Nothing was changed. See "E2E database" in apps/playwright/README.md.`,
  );
}

export function e2eDatabaseUrl(environment: Environment): string {
  const configured = environment.E2E_DATABASE_URL;
  if (!configured) refuse('E2E_DATABASE_URL is not set');

  const url = parseUrl(configured);
  if (!url || !['postgresql:', 'postgres:'].includes(url.protocol))
    refuse('E2E_DATABASE_URL is not a valid postgresql:// address');
  if (url.search || url.hash)
    refuse('E2E_DATABASE_URL has parameters, and they can redirect the connection');
  if (!LOCAL_HOSTS.includes(url.hostname))
    refuse(`the host must be one of: ${LOCAL_HOSTS.join(', ')}`);
  if (!url.username || !url.port) refuse('E2E_DATABASE_URL must name the user and the port');
  if (url.pathname !== `/${E2E_DATABASE}`) refuse(`the database must be ${E2E_DATABASE}`);

  for (const name of ['DATABASE_URL', 'TEST_DATABASE_URL'])
    if (parseUrl(environment[name] ?? '')?.pathname === url.pathname)
      refuse(`${name} also names ${E2E_DATABASE}, so the database is not dedicated to E2E`);

  return url.href;
}

async function createDatabase(url: string): Promise<void> {
  const maintenance = new URL(url);
  const database = maintenance.pathname.slice(1);
  maintenance.pathname = '/postgres';
  const client = new Client({ connectionString: maintenance.href });
  await client.connect();
  try {
    await client.query(`create database ${client.escapeIdentifier(database)}`);
  } finally {
    await client.end();
  }
}

async function connect(url: string): Promise<Client> {
  const client = new Client({ connectionString: url, keepAlive: true });
  await client.connect();
  return client;
}

export async function openE2eDatabase(url: string): Promise<Client> {
  try {
    return await connect(url);
  } catch (error) {
    if ((error as { code?: string }).code !== DATABASE_MISSING) throw error;
  }
  await createDatabase(url);
  return connect(url);
}

export async function claimE2eDatabase(client: Client, database = E2E_DATABASE): Promise<void> {
  const connected = await client.query<{ name: string }>('select current_database() as name');
  if (connected.rows[0].name !== database)
    refuse(`the server connected to another database, not to ${database}`);

  const lock = await client.query<{ claimed: boolean }>(
    'select pg_try_advisory_lock($1, $2) as claimed',
    RUN_LOCK,
  );
  if (!lock.rows[0].claimed)
    refuse(`another E2E run uses ${database}. Wait until it ends, or stop it`);

  await client.query(`
    begin;
    set local lock_timeout = '10s';
    drop schema if exists drizzle cascade;
    drop schema if exists public cascade;
    create schema public;
    commit;
  `);
}

export async function migrateE2eDatabase(client: Client): Promise<void> {
  await migrate(drizzle(client), { migrationsFolder: MIGRATIONS });
}
