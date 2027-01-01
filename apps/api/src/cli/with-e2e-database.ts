import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { constants } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import {
  claimE2eDatabase,
  e2eDatabaseUrl,
  migrateE2eDatabase,
  openE2eDatabase,
} from '../db/e2e-database';

const API_DIR = fileURLToPath(new URL('../..', import.meta.url));
const CONFIG_FILE = join(API_DIR, '.env.e2e');

let running: ChildProcess | undefined;
let stoppedBy: NodeJS.Signals | undefined;

function stop(signal: NodeJS.Signals): void {
  stoppedBy ??= signal;
  if (running?.pid) process.kill(-running.pid, 'SIGINT');
}

function exitCodeOf(code: number | null): number {
  return stoppedBy ? 128 + constants.signals[stoppedBy] : (code ?? 1);
}

function run(command: string, args: string[]): Promise<number> {
  if (stoppedBy) return Promise.resolve(exitCodeOf(null));
  return new Promise((resolve, reject) => {
    running = spawn(command, args, {
      cwd: API_DIR,
      detached: true,
      stdio: ['ignore', 'inherit', 'inherit'],
    });
    running.once('error', reject);
    running.once('exit', (code) => {
      running = undefined;
      resolve(exitCodeOf(code));
    });
  });
}

function useVerifiedEnvironment(): string {
  const file = existsSync(CONFIG_FILE) ? parseEnv(readFileSync(CONFIG_FILE, 'utf8')) : {};
  const url = e2eDatabaseUrl({
    ...process.env,
    E2E_DATABASE_URL: process.env.E2E_DATABASE_URL ?? file.E2E_DATABASE_URL,
  });
  for (const name of Object.keys(process.env)) if (name.startsWith('PG')) delete process.env[name];
  process.env.DATABASE_URL = url;
  process.env.E2E_DATABASE_READY = '1';
  return url;
}

async function main([command, ...args]: string[]): Promise<number> {
  if (!command) throw new Error('Usage: with-e2e-database <command> [args]');
  const url = useVerifiedEnvironment();
  const { host, pathname } = new URL(url);
  console.log(`\nE2E database: ${pathname.slice(1)} on ${host}. This run deletes all data in it.`);

  const database = await openE2eDatabase(url);
  database.on('error', () => {
    console.error('E2E database: the connection that holds the run lock is lost. The run stops.');
    stop('SIGTERM');
  });
  try {
    await claimE2eDatabase(database);
    await migrateE2eDatabase(database);
    console.log('E2E database: the committed migrations are applied.');
    return await run(command, args);
  } finally {
    await database.end().catch(() => undefined);
  }
}

for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const)
  process.on(signal, () => stop(signal));

try {
  process.exitCode = await main(process.argv.slice(2));
} catch (error) {
  const { message, code, cause } = error as Error & { code?: string };
  console.error(message || `E2E database is not available: ${code}`);
  if (cause instanceof Error) console.error(`Cause: ${cause.message}`);
  console.error('The API and the E2E tests did not start.');
  process.exitCode = 1;
}
