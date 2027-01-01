import { Logger } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import { sql } from 'drizzle-orm';
import { Client } from 'pg';
import { afterEach, beforeEach, describe, expect, inject, it, vi } from 'vitest';
import { TEST_DATABASE_URL } from '../test-support/test-database-url';
import { DB, DbModule, type Db } from './db.module';

type Executor = Pick<Db, 'execute'>;

describe.skipIf(!inject('dbAvailable'))('a lost database connection (real Postgres)', () => {
  let app: TestingModule;
  let db: Db;
  let admin: Client;
  const logged = vi.spyOn(Logger.prototype, 'error');

  beforeEach(async () => {
    logged.mockReset().mockImplementation(() => undefined);
    vi.stubEnv('DATABASE_URL', TEST_DATABASE_URL);
    app = await Test.createTestingModule({ imports: [DbModule] }).compile();
    db = app.get<Db>(DB);
    admin = new Client({ connectionString: TEST_DATABASE_URL });
    await admin.connect();
  });

  afterEach(async () => {
    await admin.end();
    await app.close();
    vi.unstubAllEnvs();
  });

  async function connectionOf(executor: Executor): Promise<number> {
    const { rows } = await executor.execute<{ pid: number }>(sql`select pg_backend_pid() as pid`);
    return rows[0].pid;
  }

  const terminate = (pid: number) => admin.query('select pg_terminate_backend($1)', [pid]);

  const expectLossLogged = () =>
    vi.waitFor(() =>
      expect(logged).toHaveBeenCalledWith(expect.stringContaining('Database connection lost')),
    );

  it('REQ-DBC-001 an idle connection is lost: the process logs it and opens a new one', async () => {
    const lost = await connectionOf(db);

    await terminate(lost);

    await expectLossLogged();
    expect(await connectionOf(db)).not.toBe(lost);
  });

  it('REQ-DBC-002 a connection is lost inside a transaction: only that transaction fails', async () => {
    let lost = 0;

    const work = db.transaction(async (tx) => {
      lost = await connectionOf(tx);
      await terminate(lost);
      await connectionOf(tx);
    });

    await expect(work).rejects.toThrow();
    expect(lost).toBeGreaterThan(0);
    await expectLossLogged();
    expect(await connectionOf(db)).not.toBe(lost);
  });
});
