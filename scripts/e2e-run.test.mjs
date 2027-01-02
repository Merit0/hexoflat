import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

function run(command, args, { cwd = ROOT, ...overrides } = {}) {
  const env = { ...process.env, ...overrides };
  delete env.E2E_DATABASE_READY;
  const { status, stdout, stderr } = spawnSync(command, args, { cwd, env, encoding: 'utf8' });
  return { status, output: stdout + stderr };
}

test('REQ-QA-003 the E2E stage refuses a start without a prepared database', () => {
  const { status, output } = run('sh', ['scripts/e2e-run.sh']);

  assert.equal(status, 1);
  assert.match(output, /E2E database is not prepared/);
});

test('REQ-QA-018 a direct Playwright run refuses a start without a prepared database', () => {
  const { status, output } = run('node_modules/.bin/playwright', ['test'], {
    cwd: join(ROOT, 'apps/playwright'),
  });

  assert.notEqual(status, 0);
  assert.match(output, /E2E database is not prepared/);
});

test('REQ-QA-008 a refused database does not start the command and hides the password', () => {
  const { status, output } = run(
    'node',
    ['--import', 'tsx', 'src/cli/with-e2e-database.ts', 'echo', 'command-started'],
    {
      cwd: join(ROOT, 'apps/api'),
      E2E_DATABASE_URL: 'postgresql://tester:not-for-logs@localhost:1/hexoflat',
    },
  );

  assert.equal(status, 1);
  assert.match(output, /E2E database refused: the database must be hexoflat_e2e/);
  assert.doesNotMatch(output, /command-started|not-for-logs/);
});
