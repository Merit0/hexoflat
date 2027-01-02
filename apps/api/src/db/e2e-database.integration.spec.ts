import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { afterEach, beforeEach, describe, expect, inject, it } from 'vitest';
import journal from '../../drizzle/meta/_journal.json' with { type: 'json' };
import { TEST_DATABASE_URL } from '../test-support/test-database-url';
import { claimE2eDatabase, migrateE2eDatabase, openE2eDatabase } from './e2e-database';

describe.skipIf(!inject('dbAvailable'))('the E2E database of one run (real Postgres)', () => {
  let database: string;
  let url: string;
  let clients: Client[];

  beforeEach(() => {
    database = `hexoflat_disposable_${randomUUID().replaceAll('-', '')}`;
    const target = new URL(TEST_DATABASE_URL);
    target.pathname = `/${database}`;
    url = target.href;
    clients = [];
  });

  afterEach(async () => {
    await Promise.all(clients.map((client) => client.end()));
    const admin = new Client({ connectionString: TEST_DATABASE_URL });
    await admin.connect();
    await admin.query(`drop database if exists "${database}"`);
    await admin.end();
  });

  async function open(): Promise<Client> {
    const client = await openE2eDatabase(url);
    clients.push(client);
    return client;
  }

  async function startRun(): Promise<Client> {
    const client = await open();
    await claimE2eDatabase(client, database);
    await migrateE2eDatabase(client);
    return client;
  }

  async function endRun(client: Client): Promise<void> {
    clients = clients.filter((open) => open !== client);
    await client.end();
  }

  const addUser = (client: Client) =>
    client.query(`insert into users (username, password, name) values ('e2e-left', 'x', 'x')`);

  async function countOf(client: Client, table: string): Promise<number> {
    const { rows } = await client.query<{ total: number }>(
      `select count(*)::int as total from ${table}`,
    );
    return rows[0].total;
  }

  const countOfUsers = (client: Client) => countOf(client, 'users');
  const appliedMigrations = (client: Client) => countOf(client, 'drizzle.__drizzle_migrations');

  it('REQ-QA-006 creates a missing database and applies each committed migration', async () => {
    const run = await startRun();

    expect(await appliedMigrations(run)).toBe(journal.entries.length);
    expect(await countOfUsers(run)).toBe(0);
  });

  it('REQ-QA-007 a repeated migration changes nothing', async () => {
    const run = await startRun();
    const applied = await appliedMigrations(run);

    await migrateE2eDatabase(run);

    expect(await appliedMigrations(run)).toBe(applied);
  });

  it('REQ-QA-008 a failed migration is an error with the PostgreSQL cause', async () => {
    const run = await open();
    await claimE2eDatabase(run, database);
    await run.query('create table account_roles (id int)');

    await expect(migrateE2eDatabase(run)).rejects.toMatchObject({
      cause: { message: 'relation "account_roles" already exists' },
    });
  });

  it('REQ-QA-011 a new run removes the rows and the tables of an interrupted run', async () => {
    const interrupted = await startRun();
    await addUser(interrupted);
    await interrupted.query('create table left_by_another_branch (id int)');
    await endRun(interrupted);

    const next = await startRun();

    expect(await countOfUsers(next)).toBe(0);
    const { rows } = await next.query(`select to_regclass('left_by_another_branch') as found`);
    expect(rows).toEqual([{ found: null }]);
  });

  it('REQ-QA-012 refuses a second run and keeps the data of the active run', async () => {
    const active = await startRun();
    await addUser(active);

    await expect(claimE2eDatabase(await open(), database)).rejects.toThrow(/another E2E run uses/);

    expect(await countOfUsers(active)).toBe(1);
  });

  it('REQ-QA-002 refuses a connection to another database and keeps its data', async () => {
    const other = await startRun();
    await addUser(other);

    await expect(claimE2eDatabase(other)).rejects.toThrow(/connected to another database/);

    expect(await countOfUsers(other)).toBe(1);
  });
});
