import { fileURLToPath } from 'node:url';
import path from 'node:path';
import vuePlugin from 'eslint-plugin-vue';
import tseslint from 'typescript-eslint';
import vueParser from 'vue-eslint-parser';
import prettierConfig from 'eslint-config-prettier';
import vueI18nPlugin from '@intlify/eslint-plugin-vue-i18n';
import importXPlugin from 'eslint-plugin-import-x';
import { createTypeScriptImportResolver } from 'eslint-import-resolver-typescript';

const repoRoot = path.dirname(fileURLToPath(import.meta.url));
const webTsconfigRootDir = path.join(repoRoot, 'apps/web');
const engineTsconfigRootDir = path.join(repoRoot, 'packages/engine');
const apiTsconfigRootDir = path.join(repoRoot, 'apps/api');
const playwrightTsconfigRootDir = path.join(repoRoot, 'apps/playwright');
const APP_SRC_FILES = ['apps/web/src/**/*.{ts,vue}'];
const ENGINE_SRC_FILES = ['packages/engine/src/**/*.ts'];
const API_SRC_FILES = ['apps/api/src/**/*.ts'];
// The e2e package is split in two on purpose: `e2e/**` is the test layer
// (Feature calls only, no selectors), everything else is the framework that
// owns them. The rules below are what actually keep that boundary from
// eroding — see apps/playwright/src/framework/base-component.ts.
const E2E_TEST_FILES = ['apps/playwright/e2e/**/*.ts'];
const E2E_FRAMEWORK_FILES = [
  'apps/playwright/src/**/*.ts',
  'apps/playwright/scripts/**/*.ts',
  'apps/playwright/*.ts',
];
// The i18n vertical slice (docs/I18N-PLAN.md) only migrated these 3
// components to t()/useI18n() — everywhere else in apps/web still has
// literal English text by design (future migration phase), so no-raw-text
// stays scoped here instead of failing lint repo-wide.
const I18N_MIGRATED_VUE_FILES = [
  'apps/web/src/components/overlays/settings-overlay.vue',
  'apps/web/src/components/overlays/hex-tile-details-overlay.vue',
  'apps/web/src/a-game-scenes/inventory-scene/components/token-details-panel.vue',
];
// G6 ratchet: the cycle these 2 files carry today was reviewed and
// deliberately kept, not missed — Pinia's use*Store()-at-module-scope
// pattern (world-map-store <-> hero-store from G4.5). Grandfathered to `warn` so import-x/no-cycle can go
// to `error` everywhere else without failing CI on architecture that was
// already reviewed and accepted.
const KNOWN_CYCLE_FILES = [
  'apps/web/src/stores/hero-store.ts',
  'apps/web/src/stores/world-map-store.ts',
];

const BOARD_MODULE = [
  'boards',
  'map/models',
  'map/interfaces',
  'utils/assert-never.ts',
  'utils/hash/sha256.ts',
  'utils/hex-utils.ts',
];
const BOARD_CORE = [
  'map/models/hex-map-model.ts',
  'map/models/hex-tile-model.ts',
  'map/interfaces/hex-tile-config-interface.ts',
  'utils/hex-utils.ts',
  'boards/board-id.ts',
  'boards/cell-key.ts',
  'boards/cell-type.ts',
  'boards/board-size.ts',
  'boards/exits.ts',
  'boards/board-structure.ts',
  'boards/board-seams.ts',
  'boards/board-queries.ts',
];
const BOARD_CREATOR_MODULE = [
  ...BOARD_MODULE,
  'board-creator',
  'utils/hex-line.ts',
  'utils/random-seeded.ts',
];
const BOARD_SETUP_MODULE = [
  ...BOARD_CREATOR_MODULE,
  'board-setup',
  'content/boards/recipe-schema.ts',
];
const DRAWING_TOOL_FILES = [
  'board-dimension',
  'board-linter',
  'static-board-editor',
  'static-board-serializer',
  'validate-static-board-save',
].map((name) => `packages/engine/src/board-setup/${name}.ts`);
const enginePaths = (entries) => entries.map((entry) => `packages/engine/src/${entry}`);

function closedModule(entries, allowed, exceptions = []) {
  const target = enginePaths(entries);
  const message =
    'The board and its building know no token and no content: only the croupier places a token on a cell.';
  return {
    files: target.map((entry) => (entry.endsWith('.ts') ? entry : `${entry}/**/*.ts`)),
    ignores: ['**/*.test.ts', '**/*-test-setup.ts', ...exceptions],
    rules: {
      'import-x/no-restricted-paths': [
        'error',
        {
          basePath: repoRoot,
          zones: [
            {
              target,
              from: 'packages/engine/src',
              except: allowed.map((entry) => `./${entry}`),
              message,
            },
            { target, from: 'apps', message },
          ],
        },
      ],
    },
  };
}

const PLACEMENT_ZONE = {
  target: ['packages/engine/src', 'apps'],
  from: 'packages/engine/{src,dist}/world/placement.*',
  message: 'Only the croupier writes a placement: move tokens through a Croupier.',
};
const placementOnlyForCroupier = {
  files: [...APP_SRC_FILES, ...ENGINE_SRC_FILES, ...API_SRC_FILES],
  ignores: ['croupier', 'token-registry'].map((name) => `packages/engine/src/world/${name}.ts`),
  rules: {
    'import-x/no-restricted-paths': ['error', { basePath: repoRoot, zones: [PLACEMENT_ZONE] }],
  },
};

const contentApartFromInteraction = {
  files: ['packages/engine/src/content/**/*.ts'],
  rules: {
    'import-x/no-restricted-paths': [
      'error',
      {
        basePath: repoRoot,
        zones: [
          PLACEMENT_ZONE,
          {
            target: 'packages/engine/src/content',
            from: 'packages/engine/src/token-interaction',
            message: 'Content is data: it knows no token interaction.',
          },
        ],
      },
    ],
  },
};

const TOOL_RING_DIR = 'apps/web/src/tool-ring';
const WALK_AND_RENDER = [
  'render',
  'services/hero-movement',
  'services/world',
  'composables/use-board-crossing.ts',
  'composables/use-effort-step.ts',
  'stores/hero-store.ts',
  'stores/server-world-actions.ts',
  'stores/world-map-store.ts',
].map((entry) => `apps/web/src/${entry}`);
const toolRingApart = {
  files: [TOOL_RING_DIR, ...WALK_AND_RENDER].map((entry) =>
    entry.endsWith('.ts') ? entry : `${entry}/**/*.{ts,vue}`,
  ),
  ignores: ['**/*.test.ts'],
  rules: {
    'import-x/no-restricted-paths': [
      'error',
      {
        basePath: repoRoot,
        zones: [
          PLACEMENT_ZONE,
          {
            target: TOOL_RING_DIR,
            from: 'apps/web/src',
            except: ['./tool-ring'],
            message:
              'The tool ring knows no walk, inventory or renderer: the map screen connects them.',
          },
          {
            target: WALK_AND_RENDER,
            from: TOOL_RING_DIR,
            message: 'The walk and the renderer know no tool ring: the map screen connects them.',
          },
        ],
      },
    ],
  },
};

const GAME_OWNER_FILES = [
  'packages/engine/src/world/game-boards-test-setup.ts',
  'apps/api/src/world/world-documents.ts',
];
const SKIP_TAG = '/@needs-tokens:(squads|portal|drawn|tool|quest)(\\s|$)/';
const SKIP_RULE = {
  selector: `CallExpression:matches([callee.property.name=/^(skip|todo|fixme)$/], [callee.callee.object.property.name=/^(skip|todo|fixme)$/], [callee.tag.object.property.name=/^(skip|todo|fixme)$/]):not(:has(> Literal[value=${SKIP_TAG}], > TemplateLiteral:has(> TemplateElement[value.raw=${SKIP_TAG}])))`,
  message:
    'A skipped test names its proven blocker: @needs-tokens:<squads|portal|drawn|tool|quest>.',
};
const TOKEN_RULES = [
  {
    selector: ":matches(ClassDeclaration, ClassExpression)[superClass.name='TokenRegistry']",
    message: 'Only the croupier opens a token registry: take it from a GameBoards.',
    owners: [
      'packages/engine/src/world/croupier.ts',
      'packages/engine/src/world/token-commands.test.ts',
    ],
  },
  {
    selector: "NewExpression[callee.name='GameBoards']",
    message:
      'Only an owner module opens a game; tests take testGame() from game-boards-test-setup.',
    owners: GAME_OWNER_FILES,
  },
  {
    selector:
      'CallExpression[callee.object.name=/^(registry|tokens)$/][callee.property.name=/^(put|take)$/]',
    message: 'Only the croupier writes a token placement.',
    owners: ['packages/engine/src/world/croupier.ts'],
  },
  {
    selector: "NewExpression[callee.name='Croupier']",
    message: 'A croupier belongs to its game: take it from a GameBoards.',
    owners: ['packages/engine/src/world/game-boards.ts'],
  },
  {
    ...SKIP_RULE,
    owners: [],
  },
];
const TOKEN_OWNER_FILES = [...new Set(TOKEN_RULES.flatMap(({ owners }) => owners))];
const tokenRulesFor = (file) =>
  TOKEN_RULES.filter(({ owners }) => !owners.includes(file)).map(({ selector, message }) => ({
    selector,
    message,
  }));

function closedCore(entries, message) {
  const target = enginePaths(entries);
  return {
    files: target.map((entry) => (entry.endsWith('.ts') ? entry : `${entry}/**/*.ts`)),
    ignores: ['**/*.test.ts'],
    rules: {
      'import-x/no-restricted-paths': [
        'error',
        {
          basePath: repoRoot,
          zones: [
            {
              target,
              from: 'packages/engine/src',
              except: entries.map((entry) => `./${entry}`),
              message,
            },
            { target, from: 'apps', message },
          ],
        },
      ],
      'no-restricted-imports': [
        'error',
        { patterns: [{ regex: '^(?!\\.|zod$)|/dist/', message }] },
      ],
      'no-restricted-syntax': [
        'error',
        ...tokenRulesFor(null),
        { selector: ':matches(ImportExpression, TSImportType)', message },
      ],
    },
  };
}

export default tseslint.config(
  {
    ignores: ['apps/*/dist/**', 'packages/*/dist/**', '**/back-up/**', '**/tsconfig.tsbuildinfo'],
  },

  // G6 (docs/refactoring/GOD-CLASS-REFACTORING-PLAN.md): cycles between
  // modules are invisible until something else breaks. G0 introduced this as
  // `warn` so cycles were visible without blocking; this is where they
  // graduate to `error` for any *new* cycle. The 11 cycles that already
  // exist and were reviewed (see KNOWN_CYCLE_FILES above) are grandfathered
  // back to `warn` by the override block right after this one.
  {
    files: [...APP_SRC_FILES, ...ENGINE_SRC_FILES, ...API_SRC_FILES],
    plugins: { 'import-x': importXPlugin },
    settings: {
      // Both settings below are load-bearing, and the failure mode if either
      // is missing is silent: no-cycle resolves nothing, finds no imports to
      // walk, and reports zero problems on a repo that definitely has a
      // cycle. Verified against the real world-map-store <-> combat-store
      // cycle, not assumed.
      // - resolver-next: teaches it the `@/*` alias and workspace packages.
      // - parsers: lets it *parse* the .ts files it resolved. Without this
      //   every dependency's import list comes back empty.
      'import-x/parsers': {
        '@typescript-eslint/parser': ['.ts', '.tsx', '.cts', '.mts'],
      },
      'import-x/resolver-next': [
        createTypeScriptImportResolver({
          alwaysTryTypes: true,
          project: [
            path.join(webTsconfigRootDir, 'tsconfig.json'),
            path.join(engineTsconfigRootDir, 'tsconfig.json'),
            path.join(apiTsconfigRootDir, 'tsconfig.json'),
          ],
        }),
      ],
    },
    rules: {
      'import-x/no-cycle': 'error',
    },
  },

  placementOnlyForCroupier,
  contentApartFromInteraction,
  toolRingApart,
  closedModule(BOARD_MODULE, BOARD_MODULE),
  closedModule(['board-creator'], BOARD_CREATOR_MODULE),
  closedModule(['board-setup'], BOARD_SETUP_MODULE, DRAWING_TOOL_FILES),

  {
    files: KNOWN_CYCLE_FILES,
    rules: {
      'import-x/no-cycle': 'warn',
    },
  },

  ...tseslint.configs.recommended,
  ...vuePlugin.configs['flat/recommended'],

  // Type-checked rules require parserOptions.project/projectService, which
  // we only set up for src/** below (the tree pnpm lint and lint-staged
  // actually touch). Force `files` onto every rule-only config from
  // recommendedTypeChecked so it can't leak onto untyped files like
  // vite.config.ts or commitlint.config.js and crash on missing type info.
  ...tseslint.configs.recommendedTypeChecked.map((config) => ({
    ...config,
    files: [...APP_SRC_FILES, ...ENGINE_SRC_FILES, ...API_SRC_FILES],
  })),

  // Must come last: the typescript-eslint configs above each set
  // languageOptions.parser globally (no `files` filter), which clobbers
  // vue-eslint-parser for .vue files. This block wins by being last, and
  // bundles parserOptions.project here too so nothing after it can reset
  // it via a fresh languageOptions.parserOptions object.
  {
    files: APP_SRC_FILES,
    languageOptions: {
      parser: vueParser,
      parserOptions: {
        parser: tseslint.parser,
        ecmaVersion: 'latest',
        sourceType: 'module',
        projectService: true,
        tsconfigRootDir: webTsconfigRootDir,
        extraFileExtensions: ['.vue'],
      },
    },
    rules: {
      'vue/multi-word-component-names': 'off',
      'vue/no-restricted-syntax': [
        'error',
        {
          selector:
            "VElement[name=/^(button|input|select|textarea)$/] > VStartTag:not(:has(VAttribute[directive=false][key.name='data-testid'], VAttribute[directive=true][key.argument.name='data-testid']))",
          message: 'Every button, input, select and textarea must have a data-testid attribute.',
        },
      ],
      '@typescript-eslint/no-unused-vars': 'warn',
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/explicit-function-return-type': 'off',
      // G6 ratchet (docs/refactoring/GOD-CLASS-REFACTORING-PLAN.md): pinned
      // to the measured 12.08.2026 maximum in apps/web/src after G1-G5.
      // max-lines dropped 703 -> 528 (combat-store.ts, the new largest
      // file), then 528 -> 469 on 10.11.2026 (D4b-6: hero-store.ts is the
      // largest after the offline world paths were deleted). max-lines-per-function bumped 186 -> 197 on 18.09.2026 —
      // createTilesLayer (tiles-layer.ts) overtook combat-store.test.ts
      // after gaining the rarity-frame render layer. complexity/max-depth
      // are unchanged from G0's baseline (use-move-preview.ts at complexity
      // 39, locale-keys.ts at depth 4) — not room this refactor could close.
      'max-lines': ['error', { max: 469, skipBlankLines: true, skipComments: true }],
      'max-lines-per-function': ['error', { max: 197, skipBlankLines: true, skipComments: true }],
      complexity: ['error', { max: 39 }],
      'max-depth': ['error', { max: 4 }],
    },
  },

  // Preventive guard (plan item 16): flag raw template text outside
  // t()/$t() so a new hardcoded string can't sneak back into a file that's
  // already been fully localized. Detection doesn't require locale-file
  // settings (only its --fix suggestions would), so this is deliberately
  // minimal config.
  {
    files: I18N_MIGRATED_VUE_FILES,
    plugins: { '@intlify/vue-i18n': vueI18nPlugin },
    rules: {
      // ignoreText: punctuation/glyphs, not translatable content —
      // ':' (token-details-panel.vue's "label: value" pills) and '✕' (the
      // hex-tile-details-overlay.vue close-button glyph).
      '@intlify/vue-i18n/no-raw-text': ['error', { ignoreText: [':', '✕'] }],
    },
  },

  // packages/engine has no .vue files — plain typescript-eslint parser, its own tsconfig.
  {
    files: ENGINE_SRC_FILES,
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: {
        ecmaVersion: 'latest',
        sourceType: 'module',
        projectService: true,
        tsconfigRootDir: engineTsconfigRootDir,
      },
    },
    rules: {
      '@typescript-eslint/no-unused-vars': 'warn',
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/explicit-function-return-type': 'off',
      // G6 ratchet, same rationale as the apps/web block above. Unchanged
      // from G0's baseline (371/116/43/4) — G1-G5's new engine modules
      // (move-planner.ts, combat/*, random.ts, the traits-resolver
      // additions) all landed under apply-command.ts and
      // hex-map-model.ts's existing maxima, so there was nothing to lower.
      'max-lines': ['error', { max: 371, skipBlankLines: true, skipComments: true }],
      'max-lines-per-function': ['error', { max: 116, skipBlankLines: true, skipComments: true }],
      complexity: ['error', { max: 43 }],
      'max-depth': ['error', { max: 4 }],
    },
  },

  // apps/api has no .vue files either — same plain parser setup, its own tsconfig.
  {
    files: API_SRC_FILES,
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: {
        ecmaVersion: 'latest',
        sourceType: 'module',
        projectService: true,
        tsconfigRootDir: apiTsconfigRootDir,
      },
    },
    rules: {
      '@typescript-eslint/no-unused-vars': 'warn',
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/explicit-function-return-type': 'off',
    },
  },

  {
    files: [...APP_SRC_FILES, ...ENGINE_SRC_FILES, ...API_SRC_FILES],
    ignores: TOKEN_OWNER_FILES,
    rules: { 'no-restricted-syntax': ['error', ...tokenRulesFor(null)] },
  },
  ...TOKEN_OWNER_FILES.map((file) => ({
    files: [file],
    rules: { 'no-restricted-syntax': ['error', ...tokenRulesFor(file)] },
  })),
  closedCore(BOARD_CORE, 'A board core file imports only other core files and zod.'),
  closedCore(['tools'], 'A tool knows no other game code: tools/ imports only itself and zod.'),
  closedCore(
    ['token-interaction/analyse-interaction.ts', 'enums/hex-action-type.ts'],
    'The analyser compares two token types: it knows no board, world, Placement or hero.',
  ),

  // apps/playwright, part 1: type-aware linting for the whole e2e package.
  // The one rule that matters most for Playwright is no-floating-promises —
  // a forgotten `await` on an assertion doesn't fail, it makes the test
  // permanently green, which is strictly worse than no test at all.
  {
    files: [...E2E_TEST_FILES, ...E2E_FRAMEWORK_FILES],
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: {
        ecmaVersion: 'latest',
        sourceType: 'module',
        projectService: true,
        tsconfigRootDir: playwrightTsconfigRootDir,
      },
    },
    rules: {
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-unused-vars': 'warn',
      '@typescript-eslint/no-explicit-any': 'off',
    },
  },

  // G6: bans the two escape hatches G2/G4/G5 built alternatives for —
  // localStorage (services/persistence/*-storage.ts) and Math.random()
  // (packages/engine/utils/random.ts's RNG port) — but only in the three
  // stores actually migrated off them. hero-store.ts, user-store.ts,
  // ui-settings-store.ts and game-events-store.ts still call these directly
  // by design (no persistence layer or RNG-determinism need built for them
  // yet), so banning repo-wide here would fail on code this refactor never
  // touched, not on a regression.
  {
    files: [
      'apps/web/src/stores/world-map-store.ts',
      'apps/web/src/stores/hero-inventory-store.ts',
    ],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: "MemberExpression[object.name='localStorage']",
          message:
            'Direct localStorage is not allowed here — use services/persistence/*-storage.ts instead.',
        },
        {
          selector: "CallExpression[callee.object.name='Math'][callee.property.name='random']",
          message:
            'Direct Math.random() is not allowed here — use the RNG port from @hexoflat/engine/utils/random instead.',
        },
      ],
    },
  },

  // apps/playwright, part 2: the layer boundary itself. A spec that reaches
  // for a selector or a raw `page` has stopped being a test of behaviour and
  // become a second, undocumented page object.
  {
    files: E2E_TEST_FILES,
    rules: {
      'no-restricted-syntax': [
        'error',
        SKIP_RULE,
        {
          selector:
            'CallExpression[callee.property.name=/^(getByTestId|getByRole|getByLabel|getByText|getByPlaceholder|getByAltText|getByTitle|locator)$/]',
          message:
            'Locators are not allowed in e2e/**. They belong in src/components/*.component.ts.',
        },
        {
          selector: "MemberExpression[object.name='page']",
          message: 'Direct `page` access is not allowed in e2e/**. Go through a Feature class.',
        },
        {
          selector: "MemberExpression[property.name='waitForTimeout']",
          message:
            'waitForTimeout is banned. Wait for a real condition instead (expect.poll / toHaveAttribute).',
        },
      ],
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@playwright/test',
              message: "In e2e/** import { test, expect } from '@fixtures' instead.",
            },
          ],
        },
      ],
    },
  },

  prettierConfig,
);
