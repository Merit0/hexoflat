import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  readNodeTestReport,
  readPlaywrightReport,
  readVitestReport,
  summarize,
} from './test-all.mjs';

const level = (overrides) => ({
  name: 'engine',
  tests: [{ file: 'packages/engine/src/a.test.ts:3', title: 'a', result: 'passed' }],
  problems: [],
  exitCode: 0,
  seconds: 2,
  ...overrides,
});

const vitestFile = (overrides) => ({
  testResults: [
    {
      name: '/repo/src/a.test.ts',
      status: 'passed',
      message: '',
      assertionResults: [],
      ...overrides,
    },
  ],
});

const playwrightReport = (expectedStatus, status) => ({
  suites: [
    {
      specs: [
        {
          file: 'board/a.spec.ts',
          line: 7,
          title: 'a hero steps',
          tags: ['board', 'needs-tokens:tool'],
          tests: [{ expectedStatus, results: [{ status }] }],
        },
      ],
    },
  ],
});

test('a Vitest test is read with its file and line', () => {
  const report = vitestFile({
    assertionResults: [{ fullName: 'a', status: 'failed', location: { line: 3 } }],
  });

  const { tests } = readVitestReport(report, '/repo');

  assert.deepEqual(tests, [
    { file: 'src/a.test.ts:3', title: 'a', skipTag: undefined, result: 'failed' },
  ]);
});

test('a Vitest test that never finished is failed', () => {
  const report = vitestFile({
    assertionResults: [{ fullName: 'a', status: 'pending', location: { line: 3 } }],
  });

  const { tests } = readVitestReport(report, '/repo');

  assert.equal(tests[0].result, 'failed');
});

test('a Vitest file that did not load is a problem', () => {
  const report = vitestFile({ status: 'failed', message: 'no such module' });

  const { problems } = readVitestReport(report, '/repo');

  assert.deepEqual(problems, ['src/a.test.ts did not run: no such module']);
});

test('a Vitest skip tag is read from the title', () => {
  const report = vitestFile({
    assertionResults: [{ fullName: 'a @needs-tokens:drawn', status: 'skipped' }],
  });

  const { tests } = readVitestReport(report, '/repo');

  assert.equal(tests[0].skipTag, 'needs-tokens:drawn');
});

test('a Playwright skip tag is read from the test tags', () => {
  const { tests } = readPlaywrightReport(playwrightReport('skipped', 'skipped'));

  assert.equal(tests[0].skipTag, 'needs-tokens:tool');
});

test('a skipped Playwright test is skipped', () => {
  const { tests } = readPlaywrightReport(playwrightReport('skipped', 'skipped'));

  assert.equal(tests[0].result, 'skipped');
});

test('an active Playwright test that did not run is failed', () => {
  const { tests } = readPlaywrightReport(playwrightReport('passed', 'skipped'));

  assert.equal(tests[0].result, 'failed');
});

test('a script test is read with its file and line', () => {
  const report = [{ file: '/repo/scripts/a.test.mjs', line: 3, title: 'a', result: 'passed' }];

  const { tests } = readNodeTestReport(report, '/repo');

  assert.deepEqual(tests, [
    { file: 'scripts/a.test.mjs:3', title: 'a', skipTag: undefined, result: 'passed' },
  ]);
});

test('the table has one row per level and the total', () => {
  const api = level({
    name: 'api',
    tests: [
      { file: 'apps/api/src/b.spec.ts:1', title: 'b', result: 'failed' },
      { file: 'apps/api/src/b.spec.ts:9', title: 'c', result: 'skipped' },
    ],
    exitCode: 1,
    seconds: 3,
  });

  const { rows } = summarize([level(), api]);

  assert.deepEqual(rows, [
    { level: 'engine', files: 1, passed: 1, failed: 0, skipped: 0, seconds: 2 },
    { level: 'api', files: 1, passed: 0, failed: 1, skipped: 1, seconds: 3 },
    { level: 'total', files: 2, passed: 1, failed: 1, skipped: 1, seconds: 5 },
  ]);
});

test('skipped tests are counted per tag', () => {
  const tests = [
    { file: 'a:1', title: 'x', skipTag: 'needs-tokens:drawn', result: 'skipped' },
    { file: 'a:2', title: 'y', skipTag: 'needs-tokens:drawn', result: 'skipped' },
    { file: 'a:3', title: 'z', result: 'skipped' },
  ];

  const { skippedPerTag } = summarize([level({ tests })]);

  assert.deepEqual(skippedPerTag, { 'needs-tokens:drawn': 2, 'no tag': 1 });
});

test('a failed test is named with its file and line', () => {
  const tests = [{ file: 'src/a.test.ts:3', title: 'a', result: 'failed' }];

  const { failures } = summarize([level({ tests, exitCode: 1 })]);

  assert.deepEqual(failures, ['src/a.test.ts:3 a']);
});

test('a level that fails without a failed test is named', () => {
  const { failures } = summarize([level({ exitCode: 1 })]);

  assert.deepEqual(failures, [
    'engine ended with exit code 1 and names no failed test. Read its output.',
  ]);
});
