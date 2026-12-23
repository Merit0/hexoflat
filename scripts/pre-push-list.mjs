import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const LIST_FILE = 'scripts/pre-push-list.json';
export const PLAYWRIGHT_REPORT = 'apps/playwright/test-results/results.json';
export const LAYER_DIRS = { engine: 'packages/engine', api: 'apps/api', web: 'apps/web' };
const E2E_ID = /^E2E-[A-Z]+-\d+(?=\s|$)/;

const unitEntries = (groups, layer) => groups.flatMap((group) => group[layer]);
const e2eIds = (groups, kind) => groups.flatMap((group) => group.e2e[kind]);
const e2eIdOf = (title) => E2E_ID.exec(title)?.[0];

export function missingUnitEntries(groups, exists) {
  return Object.entries(LAYER_DIRS).flatMap(([layer, dir]) =>
    unitEntries(groups, layer)
      .filter((entry) => !exists(`${dir}/${entry}`))
      .map((entry) => `${dir}/${entry} does not exist. Edit ${LIST_FILE}.`),
  );
}

export function unitEntriesWithoutPassedTest(groups, layer, passedFiles) {
  return unitEntries(groups, layer)
    .filter(
      (entry) =>
        !passedFiles.some(
          (file) => file === entry || (entry.endsWith('/') && file.startsWith(entry)),
        ),
    )
    .map((entry) => {
      const path = `${LAYER_DIRS[layer]}/${entry}`;
      return `${path} runs no passed test. Edit ${path} or ${LIST_FILE}.`;
    });
}

export function e2eListProblems(groups, tests) {
  const hook = e2eIds(groups, 'hook');
  const full = e2eIds(groups, 'full');
  const miscounted = [...new Set([...hook, ...full])].flatMap((id) => {
    const found = tests.filter((test) => e2eIdOf(test.title) === id);
    if (found.length === 1) return [];
    const files = found.map((test) => test.file).join(', ') || 'no spec';
    return [
      `${id} is found ${found.length} times (${files}), not once. Edit the spec or ${LIST_FILE}.`,
    ];
  });
  const connectedTags = groups.map((group) => group.name);
  const unlisted = tests
    .filter((test) => test.active && test.tags.some((tag) => connectedTags.includes(tag)))
    .flatMap((test) => {
      const id = e2eIdOf(test.title);
      const name = `${test.file}: "${test.title}"`;
      if (!id) return [`${name} has no E2E id. Edit the spec title and ${LIST_FILE}.`];
      if (hook.includes(id) !== full.includes(id)) return [];
      const place = hook.includes(id) ? 'both e2e lists' : 'neither e2e list';
      return [`${name} is in ${place}. Edit ${LIST_FILE}.`];
    });
  return [...miscounted, ...unlisted];
}

export function groupTagProblems(tests) {
  return tests.flatMap((test) => {
    const folder = test.file.split('/')[3];
    const groupTags = test.tags.filter((tag) => !tag.startsWith('needs-tokens:'));
    if (groupTags.length === 1 && groupTags[0] === folder) return [];
    const found = groupTags.map((tag) => `@${tag}`).join(', ') || 'none';
    return [
      `${test.file}: "${test.title}" needs exactly one group tag, @${folder}. Found: ${found}. Move the spec or edit its tag.`,
    ];
  });
}

export function hookE2eNotPassed(groups, tests) {
  return e2eIds(groups, 'hook').flatMap((id) => {
    const test = tests.find((candidate) => e2eIdOf(candidate.title) === id);
    if (test?.result === 'passed') return [];
    const name = test ? `${test.file}: "${test.title}"` : id;
    return [`${name} did not pass: ${test?.result ?? 'not run'}. Edit the spec or ${LIST_FILE}.`];
  });
}

export function passedVitestFiles(report, packageDir) {
  return report.testResults
    .filter((file) => file.assertionResults.some((test) => test.status === 'passed'))
    .map((file) => relative(packageDir, file.name));
}

export function playwrightTests(suite) {
  const own = (suite.specs ?? []).map((spec) => ({
    file: `apps/playwright/e2e/${spec.file}:${spec.line}`,
    title: spec.title,
    tags: spec.tags,
    active: spec.tests[0].expectedStatus !== 'skipped',
    result: spec.tests[0].results.at(-1)?.status,
  }));
  return [...own, ...(suite.suites ?? []).flatMap(playwrightTests)];
}

function failOn(problems) {
  if (problems.length === 0) return;
  console.error(`\nPre-push list: ${problems.length} problem(s)\n${problems.join('\n')}`);
  process.exit(1);
}

function run(args, options) {
  const result = spawnSync('pnpm', args, options);
  if (result.error) throw result.error;
  if (result.status !== 0) {
    if (result.stdout) console.error(result.stdout);
    process.exit(result.status ?? 1);
  }
  return result.stdout;
}

const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));

function runUnitLayer(root, groups, layer, reportFile) {
  const entries = unitEntries(groups, layer);
  console.log(`Pre-push list: ${layer}, ${entries.length} entries`);
  run(
    [
      '--filter',
      `@hexoflat/${layer}`,
      'test',
      '--maxWorkers=2',
      '--reporter=default',
      '--reporter=json',
      `--outputFile.json=${reportFile}`,
      ...entries,
    ],
    { cwd: root, stdio: 'inherit', env: { ...process.env, CI: '1' } },
  );
  const passed = passedVitestFiles(readJson(reportFile), join(root, LAYER_DIRS[layer]));
  failOn(unitEntriesWithoutPassedTest(groups, layer, passed));
}

function main(command) {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const { groups } = readJson(join(root, LIST_FILE));
  const commands = {
    check() {
      const listed = run(
        [
          '--silent',
          '--filter',
          '@hexoflat/playwright',
          'exec',
          'playwright',
          'test',
          '--list',
          '--reporter=json',
        ],
        {
          cwd: root,
          encoding: 'utf8',
          maxBuffer: 64 * 1024 * 1024,
          stdio: ['ignore', 'pipe', 'inherit'],
        },
      );
      const tests = playwrightTests(JSON.parse(listed));
      failOn([
        ...missingUnitEntries(groups, (path) => existsSync(join(root, path))),
        ...e2eListProblems(groups, tests),
        ...groupTagProblems(tests),
      ]);
    },
    unit() {
      const reports = mkdtempSync(join(tmpdir(), 'hexoflat-push-unit-'));
      for (const layer of Object.keys(LAYER_DIRS)) {
        runUnitLayer(root, groups, layer, join(reports, `${layer}.json`));
      }
    },
    'e2e-grep'() {
      console.log(`(${e2eIds(groups, 'hook').join('|')})(?=\\s|$)`);
    },
    'e2e-passed'() {
      failOn(hookE2eNotPassed(groups, playwrightTests(readJson(join(root, PLAYWRIGHT_REPORT)))));
    },
  };
  commands[command]();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main(process.argv[2]);
