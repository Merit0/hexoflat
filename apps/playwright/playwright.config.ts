import { defineConfig, devices } from '@playwright/test';
import { BROWSER_API_URL, WEB_PORT, WEB_URL } from './src/config/env';
import { allureReporterOptions } from './src/config/allure';

const REFUSE_UNPREPARED_DATABASE =
  process.env.E2E_DATABASE_READY === '1'
    ? ''
    : 'echo "The E2E database is not prepared. Run sh scripts/pre-push-e2e.sh instead." >&2; exit 1; ';

export default defineConfig({
  testDir: './e2e',
  globalSetup: './global-setup.ts',
  fullyParallel: true,
  forbidOnly: process.env.E2E_PRE_PUSH === '1',
  // The slowest test of a full run takes ~36 s, so 60 s is ~1.7x headroom for
  // a loaded machine; a test that needs more is a problem to fix, not a
  // number to raise per test.
  timeout: 60_000,
  // One retry exists only to film the failure (see video below);
  // failOnFlakyTests keeps a test that passes on retry red, so flakiness is
  // still never quietly retried away.
  retries: 1,
  failOnFlakyTests: true,
  // Each worker renders a Pixi board. CPU-based defaults
  // oversubscribe local machines and can consume the entire test timeout.
  workers: 2,

  reporter: [
    ['list'],
    ['html', { open: 'never' }],
    ['./src/config/local-allure-reporter.ts', allureReporterOptions],
    ['json', { outputFile: 'test-results/results.json' }],
  ],

  use: {
    baseURL: WEB_URL,
    trace: { mode: 'on-first-retry', screenshots: false },
    screenshot: 'only-on-failure',
    video: {
      // Playwright cannot record a failure after the fact, so
      // retain-on-failure films every test just to delete the passing ones
      // (a Pixi board plus ffmpeg per worker). We film only the retry of a
      // failed test instead.
      mode: 'on-first-retry',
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
  // previewed on the port in apps/api's CORS_ORIGIN.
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
      REFUSE_UNPREPARED_DATABASE +
      'pnpm -w exec turbo run build --filter=@hexoflat/engine && ' +
      'VITE_E2E_HOOKS=true VITE_SHOP_TRADE_TAB=true VITE_AUTH_HERO_CODE=true VITE_AUTH_PASSKEY=true ' +
      'VITE_AUTH_GUARDIAN_SIGNUP=true VITE_AUTH_PLACEHOLDER_LINKS=true ' +
      'pnpm --filter @hexoflat/web run build && ' +
      `pnpm --filter @hexoflat/web exec vite preview --port ${WEB_PORT} --strictPort`,
    url: WEB_URL,
    env: { VITE_API_URL: BROWSER_API_URL },
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
