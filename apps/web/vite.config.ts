import { defineConfig, type Plugin } from 'vitest/config';
import vue from '@vitejs/plugin-vue';
import path from 'node:path';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { STATIC_BOARD_SAVE_ENDPOINT } from './src/services/dev/static-board-save-endpoint';
import { BOARD_MODEL_SAVE_ENDPOINT } from './src/services/dev/board-model-save-endpoint';
import { DELVE_ACCESS_ENDPOINT } from './src/services/dev/delve-access-endpoint';

const engineSourceDir = path.resolve(__dirname, '../../packages/engine/src');
const boardsContentDir = path.join(engineSourceDir, 'content/boards');

interface DevFileSaveResult {
  status: number;
  body: unknown;
  fileName?: string;
  fileContent?: string;
}

function devFileSavePlugin(options: {
  name: string;
  endpoint: string;
  handlerModule: string;
  handlerExport: string;
  targetDir: string;
  sourceFile?: string;
}): Plugin {
  return {
    name: options.name,
    configureServer(server) {
      server.middlewares.use(options.endpoint, (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end();
          return;
        }

        if (options.sourceFile && req.headers['content-type'] !== 'application/json') {
          res.statusCode = 415;
          res.end();
          return;
        }

        let rawBody = '';
        req.on('data', (chunk) => {
          rawBody += chunk;
        });
        req.on('end', () => {
          void (async () => {
            const handlerModule = await server.ssrLoadModule(options.handlerModule);
            const handle = handlerModule[options.handlerExport] as (
              rawBody: string,
              currentSource?: string,
            ) => DevFileSaveResult;
            const currentSource = options.sourceFile
              ? readFileSync(path.join(options.targetDir, options.sourceFile), 'utf8')
              : undefined;
            const result = handle(rawBody, currentSource);

            if (result.fileName && result.fileContent) {
              const target = path.join(options.targetDir, result.fileName);
              if (options.sourceFile) {
                const temporary = `${target}.${process.pid}.tmp`;
                writeFileSync(temporary, result.fileContent);
                renameSync(temporary, target);
              } else {
                writeFileSync(target, result.fileContent);
              }
            }

            res.statusCode = result.status;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(result.body));
          })().catch((error: unknown) => {
            server.config.logger.error(String(error));
            res.statusCode = 500;
            res.end();
          });
        });
      });
    },
  };
}

function devStaticBoardSavePlugin(): Plugin {
  return devFileSavePlugin({
    name: 'hexoflat-dev-static-board-save',
    endpoint: STATIC_BOARD_SAVE_ENDPOINT,
    handlerModule: '/src/services/dev/static-board-save-handler.ts',
    handlerExport: 'handleStaticBoardSaveRequest',
    targetDir: path.join(boardsContentDir, 'static'),
  });
}

function devBoardModelSavePlugin(): Plugin {
  return devFileSavePlugin({
    name: 'hexoflat-dev-board-model-save',
    endpoint: BOARD_MODEL_SAVE_ENDPOINT,
    handlerModule: '/src/services/dev/board-model-save-handler.ts',
    handlerExport: 'handleBoardModelSaveRequest',
    targetDir: path.join(boardsContentDir, 'models'),
  });
}

function devDelveAccessPlugin(): Plugin {
  return devFileSavePlugin({
    name: 'hexoflat-dev-delve-access',
    endpoint: DELVE_ACCESS_ENDPOINT,
    handlerModule: '/src/services/dev/delve-access-handler.ts',
    handlerExport: 'handleDelveAccessRequest',
    targetDir: path.resolve(boardsContentDir, '../delves'),
    sourceFile: 'delve-access.content.ts',
  });
}

export default defineConfig({
  // GitHub Pages serves this repo at https://<user>.github.io/hexoflat/,
  // so assets need that prefix in production. Local dev/build stays at '/'.
  base: process.env.GITHUB_PAGES ? '/hexoflat/' : '/',
  plugins: [vue(), devStaticBoardSavePlugin(), devBoardModelSavePlugin(), devDelveAccessPlugin()],
  build: {
    rollupOptions: {
      onwarn(warning, defaultHandler) {
        if (warning.code === 'INVALID_ANNOTATION' && warning.id?.includes('/node_modules/zod/')) {
          return;
        }
        defaultHandler(warning);
      },
      output: {
        manualChunks(id) {
          if (!id.includes('/node_modules/')) return undefined;
          if (
            /\/node_modules\/(\.pnpm\/)?(vue|@vue|pinia|vue-router|vue-i18n|@intlify)[@/]/.test(id)
          ) {
            return 'vendor-vue';
          }
          if (id.includes('/@tanstack/')) return 'vendor-query';
          if (id.includes('/zod/')) return 'vendor-zod';
          return undefined;
        },
      },
    },
  },
  server: {
    open: true,
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
      '@core': path.resolve(__dirname, 'src/core'),
      '@components': path.resolve(__dirname, 'src/components'),
      '@stores': path.resolve(__dirname, 'src/stores'),
    },
  },
  test: {
    // happy-dom, not 'node': store tests need real localStorage/window
    // timers (Pinia stores here call window.setInterval/setTimeout and
    // localStorage directly, not through an injectable port yet).
    environment: 'happy-dom',
    alias: [
      { find: /^@hexoflat\/engine(?=\?|$)/, replacement: path.join(engineSourceDir, 'index.ts') },
      { find: /^@hexoflat\/engine\//, replacement: `${engineSourceDir}/` },
    ],
    setupFiles: ['./vitest.setup.ts'],
    include: ['src/**/*.{test,spec}.ts', 'scripts/**/*.test.ts'],
    // Content tests moved to packages/engine (Phase 3); apps/web is only
    // gaining unit tests now, so allow an empty run instead of failing CI
    // for any package/dir that still has none.
    passWithNoTests: true,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html'],
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.{test,spec}.ts', 'src/main.ts', 'src/env.d.ts'],
    },
  },
});
