import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  e2eListProblems,
  groupTagProblems,
  hookE2eNotPassed,
  missingUnitEntries,
  passedVitestFiles,
  playwrightTests,
  unitEntriesWithoutPassedTest,
} from './pre-push-list.mjs';

const groups = [
  {
    name: 'board',
    engine: ['src/boards/', 'src/world/world.test.ts'],
    api: ['src/world/world.integration.spec.ts'],
    web: ['src/stores/hero-store.test.ts'],
    e2e: { hook: ['E2E-BOARD-01'], full: ['E2E-BOARD-05'] },
  },
];

const listed = (title, overrides) => ({
  file: 'apps/playwright/e2e/board/a.spec.ts:7',
  title,
  tags: ['board'],
  active: true,
  result: 'passed',
  ...overrides,
});

const approved = [listed('E2E-BOARD-01 a hero steps'), listed('E2E-BOARD-05 effort')];

test('a list whose files all exist has no missing entry', () => {
  const missing = missingUnitEntries(groups, () => true);

  assert.deepEqual(missing, []);
});

test('a listed file that does not exist is named', () => {
  const missing = missingUnitEntries(
    groups,
    (path) => path !== 'apps/web/src/stores/hero-store.test.ts',
  );

  assert.deepEqual(missing, [
    'apps/web/src/stores/hero-store.test.ts does not exist. Edit scripts/pre-push-list.json.',
  ]);
});

test('a listed folder that does not exist is named', () => {
  const missing = missingUnitEntries(groups, (path) => path !== 'packages/engine/src/boards/');

  assert.deepEqual(missing, [
    'packages/engine/src/boards/ does not exist. Edit scripts/pre-push-list.json.',
  ]);
});

test('a file and a folder with a passed test are accepted', () => {
  const problems = unitEntriesWithoutPassedTest(groups, 'engine', [
    'src/boards/board.test.ts',
    'src/world/world.test.ts',
  ]);

  assert.deepEqual(problems, []);
});

test('a listed file without a passed test is named', () => {
  const problems = unitEntriesWithoutPassedTest(groups, 'engine', ['src/boards/board.test.ts']);

  assert.deepEqual(problems, [
    'packages/engine/src/world/world.test.ts runs no passed test. Edit packages/engine/src/world/world.test.ts or scripts/pre-push-list.json.',
  ]);
});

test('a Vitest file with only skipped tests is not a passed file', () => {
  const report = {
    testResults: [
      { name: '/repo/src/a.test.ts', assertionResults: [{ status: 'skipped' }] },
      {
        name: '/repo/src/b.test.ts',
        assertionResults: [{ status: 'skipped' }, { status: 'passed' }],
      },
    ],
  };

  const files = passedVitestFiles(report, '/repo');

  assert.deepEqual(files, ['src/b.test.ts']);
});

test('a complete e2e list has no problem', () => {
  const problems = e2eListProblems(groups, approved);

  assert.deepEqual(problems, []);
});

test('a listed e2e id without a test is named', () => {
  const problems = e2eListProblems(groups, [listed('E2E-BOARD-01 a hero steps')]);

  assert.deepEqual(problems, [
    'E2E-BOARD-05 is found 0 times (no spec), not once. Edit the spec or scripts/pre-push-list.json.',
  ]);
});

test('a listed e2e id with two tests is named with both specs', () => {
  const copy = listed('E2E-BOARD-01 a copy', { file: 'apps/playwright/e2e/board/b.spec.ts:9' });

  const problems = e2eListProblems(groups, [...approved, copy]);

  assert.deepEqual(problems, [
    'E2E-BOARD-01 is found 2 times (apps/playwright/e2e/board/a.spec.ts:7, apps/playwright/e2e/board/b.spec.ts:9), not once. Edit the spec or scripts/pre-push-list.json.',
  ]);
});

test('an active test of a connected group without an id is named', () => {
  const problems = e2eListProblems(groups, [...approved, listed('a new journey')]);

  assert.deepEqual(problems, [
    'apps/playwright/e2e/board/a.spec.ts:7: "a new journey" has no E2E id. Edit the spec title and scripts/pre-push-list.json.',
  ]);
});

test('an active test whose id is in neither e2e list is named', () => {
  const problems = e2eListProblems(groups, [...approved, listed('E2E-BOARD-06 new')]);

  assert.deepEqual(problems, [
    'apps/playwright/e2e/board/a.spec.ts:7: "E2E-BOARD-06 new" is in neither e2e list. Edit scripts/pre-push-list.json.',
  ]);
});

test('an active test whose id is in both e2e lists is named', () => {
  const bothLists = [{ ...groups[0], e2e: { hook: ['E2E-BOARD-01'], full: ['E2E-BOARD-01'] } }];

  const problems = e2eListProblems(bothLists, [listed('E2E-BOARD-01 a hero steps')]);

  assert.deepEqual(problems, [
    'apps/playwright/e2e/board/a.spec.ts:7: "E2E-BOARD-01 a hero steps" is in both e2e lists. Edit scripts/pre-push-list.json.',
  ]);
});

test('a skipped test of a connected group needs no id', () => {
  const skipped = listed('fog @needs-tokens:drawn', { active: false });

  const problems = e2eListProblems(groups, [...approved, skipped]);

  assert.deepEqual(problems, []);
});

test('an active test of a group that is not connected needs no id', () => {
  const problems = e2eListProblems(groups, [...approved, listed('login', { tags: ['auth'] })]);

  assert.deepEqual(problems, []);
});

test('a spec with the tag of its folder has no problem', () => {
  const problems = groupTagProblems([listed('fog', { tags: ['board', 'needs-tokens:drawn'] })]);

  assert.deepEqual(problems, []);
});

test('a spec in the folder of another group is named', () => {
  const problems = groupTagProblems([listed('login', { tags: ['auth'] })]);

  assert.deepEqual(problems, [
    'apps/playwright/e2e/board/a.spec.ts:7: "login" needs exactly one group tag, @board. Found: @auth. Move the spec or edit its tag.',
  ]);
});

test('a spec with two group tags is named', () => {
  const problems = groupTagProblems([listed('login', { tags: ['board', 'auth'] })]);

  assert.deepEqual(problems, [
    'apps/playwright/e2e/board/a.spec.ts:7: "login" needs exactly one group tag, @board. Found: @board, @auth. Move the spec or edit its tag.',
  ]);
});

test('hook e2e that all passed have no problem', () => {
  const problems = hookE2eNotPassed(groups, approved);

  assert.deepEqual(problems, []);
});

test('a skipped hook e2e is named', () => {
  const problems = hookE2eNotPassed(groups, [
    listed('E2E-BOARD-01 a hero steps', { result: 'skipped' }),
  ]);

  assert.deepEqual(problems, [
    'apps/playwright/e2e/board/a.spec.ts:7: "E2E-BOARD-01 a hero steps" did not pass: skipped. Edit the spec or scripts/pre-push-list.json.',
  ]);
});

test('a hook e2e absent from the report is named', () => {
  const problems = hookE2eNotPassed(groups, []);

  assert.deepEqual(problems, [
    'E2E-BOARD-01 did not pass: not run. Edit the spec or scripts/pre-push-list.json.',
  ]);
});

test('Playwright tests are read from nested suites with their last result', () => {
  const report = {
    suites: [
      {
        suites: [
          {
            specs: [
              {
                file: 'board/a.spec.ts',
                line: 7,
                title: 'E2E-BOARD-01 a hero steps',
                tags: ['board'],
                tests: [
                  {
                    expectedStatus: 'passed',
                    results: [{ status: 'failed' }, { status: 'passed' }],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  };

  const tests = playwrightTests(report);

  assert.deepEqual(tests, [approved[0]]);
});
