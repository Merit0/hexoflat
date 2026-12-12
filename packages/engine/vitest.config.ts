import { configDefaults, defineConfig } from 'vitest/config';

const SEQUENTIAL = [
  'src/battle/battle-storage-access.static.test.ts',
  'src/delves/delve-record.test.ts',
  'src/world/delve-generation-output.characterization.test.ts',
];

export default defineConfig({
  test: {
    environment: 'node',
    // Board-generation contracts replay hundreds of seeds (REQ-BOARD-*); with v8
    // coverage on a CI runner they exceed vitest's 5s default by a wide margin.
    testTimeout: 120_000,
    projects: [
      {
        extends: true,
        test: {
          name: 'engine',
          include: ['src/**/*.{test,spec}.ts'],
          exclude: [...configDefaults.exclude, ...SEQUENTIAL],
        },
      },
      {
        extends: true,
        test: {
          name: 'engine-slow',
          include: SEQUENTIAL,
          fileParallelism: false,
          sequence: { groupOrder: 1 },
        },
      },
    ],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html'],
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.{test,spec}.ts'],
      // Floor of the actual coverage as of 2026-08 — a floor, not a target:
      // guards against regressions, doesn't imply these numbers are good enough.
      thresholds: {
        statements: 51,
        branches: 30,
        functions: 54,
        lines: 53,
      },
    },
  },
});
