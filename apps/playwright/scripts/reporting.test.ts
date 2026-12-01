import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FullConfig } from '@playwright/test';
import type { TestCase } from '@playwright/test/reporter';
import { AllureReporter } from 'allure-playwright';
import { afterEach, expect, it, vi } from 'vitest';
import LocalAllureReporter from '../src/config/local-allure-reporter';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.resetModules();
});

it('keeps retry traces and failure screenshots locally without recording trace frames', async () => {
  vi.stubEnv('CI', '');
  const { default: config } = await import('../playwright.config');

  expect(config.use?.trace).toEqual({ mode: 'on-first-retry', screenshots: false });
  expect(config.use?.screenshot).toBe('only-on-failure');
  expect(config.use?.video).toMatchObject({ mode: 'on-first-retry' });
  expect(config.reporter).toContainEqual([
    './src/config/local-allure-reporter.ts',
    expect.any(Object),
  ]);
});

it('clears stale results once in the selected output directory when tests actually start', () => {
  const outputDir = mkdtempSync(join(tmpdir(), 'hexoflat-allure-'));
  try {
    const resultsDir = join(outputDir, 'allure-results');
    const previousResult = join(resultsDir, 'previous-result.json');
    const currentResult = join(resultsDir, 'current-result.json');
    const siblingArtifact = join(outputDir, 'playwright-output.txt');
    mkdirSync(resultsDir);
    writeFileSync(previousResult, '{}');
    writeFileSync(siblingArtifact, '');

    vi.spyOn(AllureReporter.prototype, 'onTestBegin').mockImplementation(() => undefined);
    const reporter = new LocalAllureReporter({});
    reporter.onConfigure({ projects: [{ outputDir }] } as FullConfig);
    expect(existsSync(previousResult)).toBe(true);

    reporter.onTestBegin({} as TestCase);
    expect(existsSync(previousResult)).toBe(false);
    expect(existsSync(siblingArtifact)).toBe(true);

    mkdirSync(resultsDir, { recursive: true });
    writeFileSync(currentResult, '{}');
    reporter.onTestBegin({} as TestCase);
    expect(existsSync(currentResult)).toBe(true);
  } finally {
    rmSync(outputDir, { recursive: true, force: true });
  }
});

it('keeps full traces and the raw Allure results directory in CI', async () => {
  vi.stubEnv('CI', 'true');
  const { default: config } = await import('../playwright.config');

  expect(config.use?.trace).toBe('on-first-retry');
  expect(config.reporter).toContainEqual([
    'allure-playwright',
    expect.objectContaining({ resultsDir: 'allure-results' }),
  ]);
});
