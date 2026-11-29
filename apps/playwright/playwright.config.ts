import { defineConfig, devices } from '@playwright/test';
import { WEB_PORT, WEB_URL } from './src/config/env';
import { allureReporterOptions } from './src/config/allure';

const devBoardFlags =
  process.env.E2E_BOARD_DIAGNOSTICS === '1'
    ? 'NODE_ENV=development VITE_DEV_BOARD_PANEL=true VITE_E2E_BOARD_DIAGNOSTICS=true '
    : '';

export default defineConfig({
  testDir: './e2e',
  // Keep long scenarios in CI/full runs; pushes run the regular suite unless
  // the caller explicitly opts in (test:e2e:slow / E2E_INCLUDE_SLOW=1).
  testIgnore:
    process.env.E2E_PRE_PUSH === '1' && process.env.E2E_INCLUDE_SLOW !== '1' ? ['**/slow/**'] : [],
  globalSetup: './global-setup.ts',
  fullyParallel: true,
  forbidOnly: !!process.env.CI || process.env.E2E_PRE_PUSH === '1',
  // The slowest test of a full run takes ~36 s, so 60 s is ~1.7x headroom for
  // a loaded machine; a test that needs more is a problem to fix, not a
  // number to raise per test.
  timeout: 60_000,
  // Two retries on CI is the community standard for a suite that talks to a
  // real API and a real browser. Locally one retry exists only to film the
  // failure (see video below); failOnFlakyTests keeps a test that passes on
  // retry red, so flakiness is still never quietly retried away.
  retries: process.env.CI ? 2 : 1,
  failOnFlakyTests: !process.env.CI,
  // Each worker renders a Pixi board. CPU-based defaults
  // oversubscribe local machines and can consume the entire test timeout.
  workers: process.env.CI ? 1 : 2,
  maxFailures: process.env.CI ? 10 : undefined,

  // allure-playwright only writes raw result JSON (allure-results/) — the
  // browsable HTML report is a separate build step (`report:allure:generate`,
  // via the `allure-commandline` CLI), run in CI after the test run.
  // Environment info and failure categories are configured declaratively in
  // src/config/allure.ts, so no spec ever has to mention reporting.
  reporter: process.env.CI
    ? [
        ['list'],
        ['html', { open: 'never' }],
        // blob keeps `merge-reports` available for the day this suite is
        // sharded across runners.
        ['blob', { outputDir: 'blob-report' }],
        ['allure-playwright', allureReporterOptions],
      ]
    : [['list'], ['html', { open: 'never' }], ['allure-playwright', allureReporterOptions]],

  use: {
    baseURL: WEB_URL,
    // Trace is the primary CI debugging tool — full DOM snapshots, network
    // and the action log, at essentially no cost on green runs.
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: {
      // Playwright cannot record a failure after the fact, so
      // retain-on-failure films every test just to delete the passing ones
      // (a Pixi board plus ffmpeg per worker). Locally we film only the
      // retry of a failed test instead; CI keeps retain-on-failure.
      mode: process.env.CI ? 'retain-on-failure' : 'on-first-retry',
      size: { width: 1280, height: 720 },
      // Action and step captions burned onto the video. For a canvas game
      // this is the only way to see *what* a click at (x, y) was trying to
      // do — hence the insistence on wrapping every Feature method in
      // `test.step` (see src/framework/base-feature.ts).
      show: {
        actions: { duration: 500, position: 'top-right', fontSize: 14 },
        test: { level: 'step', position: 'top-left', fontSize: 12 },
      },
    },
  },

  expect: {
    // Canvas rendering differs by GPU/OS in its antialiasing, so any future
    // screenshot comparison needs a tolerance or it will flake between macOS
    // and ubuntu-latest. No screenshot assertions exist yet — this is the
    // groundwork, see the note in docs about deferring that work.
    toHaveScreenshot: { maxDiffPixelRatio: 0.02, threshold: 0.01 },
  },

  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],

  // apps/api + Postgres are external dependencies (see global-setup.ts's
  // health check) — only apps/web is a webServer Playwright owns, built +
  // previewed on the fixed port apps/api's CORS_ORIGIN defaults to.
  webServer: {
    // VITE_E2E_HOOKS=true is what makes the build expose
    // `window.__HEXOFLAT_TEST__` (apps/web/src/e2e/test-hooks.ts). Without
    // it the board hooks are dead code and tree-shaken away, which is
    // exactly what the production build wants.
    //
    // `pnpm --filter <pkg> run preview -- --port ...` doesn't strip the `--`
    // the way plain `pnpm run` does, so vite's CLI parser treats
    // `--port`/`--strictPort` as raw passthrough args instead of flags and
    // silently falls back to its default port (4173) — `exec` invokes vite
    // directly, no script-argument indirection involved.
    command:
      devBoardFlags +
      'VITE_E2E_HOOKS=true VITE_SHOP_TRADE_TAB=true VITE_AUTH_HERO_CODE=true VITE_AUTH_PASSKEY=true ' +
      'VITE_AUTH_GUARDIAN_SIGNUP=true VITE_AUTH_PLACEHOLDER_LINKS=true ' +
      'pnpm --filter @hexoflat/web run build && ' +
      `pnpm --filter @hexoflat/web exec vite preview --port ${WEB_PORT} --strictPort`,
    url: WEB_URL,
    reuseExistingServer: !process.env.CI && process.env.E2E_PRE_PUSH !== '1',
    timeout: 120_000,
  },
});
