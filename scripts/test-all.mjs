import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LAYER_DIRS, PLAYWRIGHT_REPORT, playwrightTests } from './pre-push-list.mjs';

const VITEST_LEVELS = [...Object.keys(LAYER_DIRS), 'playwright'];
const LEVEL_ENV = { api: { CI: '1' } };
const VITEST_RESULTS = { passed: 'passed', skipped: 'skipped', todo: 'skipped' };
const SKIP_TAG = /needs-tokens:[a-z]+/;

const count = (tests, result) => tests.filter((test) => test.result === result).length;

export function readVitestReport(report, root) {
  const files = report.testResults.map((file) => ({
    path: relative(root, file.name),
    failed: file.status === 'failed',
    message: file.message,
    tests: file.assertionResults.map((test) => ({
      file: `${relative(root, file.name)}:${test.location?.line}`,
      title: test.fullName,
      skipTag: SKIP_TAG.exec(test.fullName)?.[0],
      result: VITEST_RESULTS[test.status] ?? 'failed',
    })),
  }));
  return {
    tests: files.flatMap((file) => file.tests),
    problems: files
      .filter((file) => file.failed && count(file.tests, 'failed') === 0)
      .map((file) => `${file.path} did not run: ${file.message}`),
  };
}

export function readPlaywrightReport(report) {
  const resultOf = ({ active, result }) => {
    if (!active) return 'skipped';
    return result === 'passed' ? 'passed' : 'failed';
  };
  return {
    tests: playwrightTests(report).map((test) => ({
      file: test.file,
      title: test.title,
      skipTag: test.tags.find((tag) => SKIP_TAG.test(tag)),
      result: resultOf(test),
    })),
    problems: [],
  };
}

export function readNodeTestReport(tests, root) {
  return {
    tests: tests.map(({ file, line, title, result }) => ({
      file: `${relative(root, file)}:${line}`,
      title,
      skipTag: SKIP_TAG.exec(title)?.[0],
      result,
    })),
    problems: [],
  };
}

function levelProblems({ name, tests, problems, exitCode }) {
  if (exitCode === 0 || problems.length > 0 || count(tests, 'failed') > 0) return problems;
  return [`${name} ended with exit code ${exitCode} and names no failed test. Read its output.`];
}

export function summarize(levels) {
  const rowOf = (level, tests, seconds) => ({
    level,
    files: new Set(tests.map((test) => test.file.replace(/:\w+$/, ''))).size,
    passed: count(tests, 'passed'),
    failed: count(tests, 'failed'),
    skipped: count(tests, 'skipped'),
    seconds: Math.round(seconds),
  });
  const tests = levels.flatMap((level) => level.tests);
  const seconds = levels.reduce((sum, level) => sum + level.seconds, 0);
  const skippedPerTag = {};
  for (const { skipTag } of tests.filter((test) => test.result === 'skipped')) {
    const tag = skipTag ?? 'no tag';
    skippedPerTag[tag] = (skippedPerTag[tag] ?? 0) + 1;
  }
  return {
    rows: [
      ...levels.map((level) => rowOf(level.name, level.tests, level.seconds)),
      rowOf('total', tests, seconds),
    ],
    skippedPerTag,
    failures: [
      ...tests
        .filter((test) => test.result === 'failed')
        .map((test) => `${test.file} ${test.title}`),
      ...levels.flatMap(levelProblems),
    ],
  };
}

function prepare(name, command, args, root) {
  const { status, error } = spawnSync(command, args, { cwd: root, stdio: 'inherit' });
  if (status === 0) return;
  console.error(`\ntest:all stopped before the tests: ${name} (${error?.message ?? 'see above'}).`);
  process.exit(1);
}

function runLevel({ name, command, args, env, reportFile, read }, root) {
  console.log(`\ntest:all: ${name}`);
  const startedAt = Date.now();
  const { status } = spawnSync(command, args, {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, ...env },
  });
  const content = existsSync(reportFile)
    ? read(JSON.parse(readFileSync(reportFile, 'utf8')))
    : { tests: [], problems: [`${name} wrote no report. Read its output.`] };
  return { name, ...content, exitCode: status, seconds: (Date.now() - startedAt) / 1000 };
}

function vitestLevel(layer, reports, root) {
  const reportFile = join(reports, `${layer}.json`);
  return {
    name: layer === 'playwright' ? 'playwright unit' : layer,
    command: 'pnpm',
    args: [
      '--filter',
      `@hexoflat/${layer}`,
      'test',
      '--reporter=default',
      '--reporter=json',
      `--outputFile.json=${reportFile}`,
      '--includeTaskLocation',
    ],
    env: LEVEL_ENV[layer],
    reportFile,
    read: (report) => readVitestReport(report, root),
  };
}

function scriptsLevel(reports, root) {
  const reportFile = join(reports, 'scripts.json');
  return {
    name: 'scripts',
    command: 'node',
    args: [
      '--test',
      '--test-reporter=spec',
      '--test-reporter-destination=stdout',
      '--test-reporter=./scripts/node-test-reporter.mjs',
      `--test-reporter-destination=${reportFile}`,
      'scripts/*.test.mjs',
    ],
    reportFile,
    read: (report) => readNodeTestReport(report, root),
  };
}

function main() {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const reports = join(root, 'logs/test-all', new Date().toISOString().replace(/[:.]/g, '-'));
  const e2eReport = join(root, PLAYWRIGHT_REPORT);

  prepare(
    'PostgreSQL is not available',
    'docker',
    'compose -f docker-compose.dev.yml up -d --wait --wait-timeout 60 postgres'.split(' '),
    root,
  );
  prepare(
    'the engine build failed',
    'pnpm',
    ['--filter', '@hexoflat/engine', 'run', 'build'],
    root,
  );
  mkdirSync(reports, { recursive: true });
  rmSync(e2eReport, { force: true });

  const levels = [
    ...VITEST_LEVELS.map((layer) => vitestLevel(layer, reports, root)),
    scriptsLevel(reports, root),
    {
      name: 'e2e',
      command: 'sh',
      args: ['scripts/pre-push-e2e.sh', '--retries=0'],
      reportFile: e2eReport,
      read: readPlaywrightReport,
    },
  ].map((level) => runLevel(level, root));
  if (existsSync(e2eReport)) copyFileSync(e2eReport, join(reports, 'e2e.json'));

  const { rows, skippedPerTag, failures } = summarize(levels);
  console.log(`\nReports: ${relative(root, reports)}`);
  console.table(rows);
  console.log('Skipped tests per tag');
  console.table(skippedPerTag);
  console.log(`Failed: ${failures.length}\n${failures.join('\n')}`);
  if (failures.length > 0) process.exit(1);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
