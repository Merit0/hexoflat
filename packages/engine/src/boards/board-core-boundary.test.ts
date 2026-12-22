import { describe, expect, it } from 'vitest';
import { boundaryErrors, importGraphFrom } from './board-core-test-setup';

const CORE_FILE = 'boards/board-structure.ts';
const MODEL = 'map/models/hex-map-model.ts';

const CORE = [
  'boards/board-id.ts',
  'boards/board-seams.ts',
  'boards/board-size.ts',
  'boards/board-structure.ts',
  'boards/cell-type.ts',
  'boards/exits.ts',
  'map/interfaces/hex-tile-config-interface.ts',
  'map/models/hex-map-model.ts',
  'map/models/hex-tile-model.ts',
  'utils/hex-utils.ts',
];
const TEMPORARY = ['enums/complexity.ts', 'utils/plain-copy.ts'];

describe('REQ-BOARD-DEP-01 a core file refuses every form of a forbidden dependency', () => {
  it.each([
    [
      'value import',
      'import-x/no-restricted-paths',
      "import { moveHero } from '../world/hero-presence';\nmoveHero;",
    ],
    ['side-effect import', 'import-x/no-restricted-paths', "import '../world/hero-presence';"],
    [
      'type-only import',
      'import-x/no-restricted-paths',
      "import type { HeroBoard } from '../world/hero-presence';",
    ],
    [
      'export-from',
      'import-x/no-restricted-paths',
      "export { moveHero } from '../world/hero-presence';",
    ],
    [
      'type-only export-from',
      'import-x/no-restricted-paths',
      "export type { HeroBoard } from '../world/hero-presence';",
    ],
    ['export-all', 'import-x/no-restricted-paths', "export * from '../world/hero-presence';"],
    [
      'dynamic import()',
      'no-restricted-syntax',
      "export const load = () => import('../world/hero-presence');",
    ],
    [
      'import() type',
      'no-restricted-syntax',
      "export type Hero = import('../world/hero-presence').HeroBoard;",
    ],
    [
      'package name',
      'no-restricted-imports',
      "import { moveHero } from '@hexoflat/engine/world/hero-presence';\nmoveHero;",
    ],
    ['package root', 'no-restricted-imports', "export type { HeroBoard } from '@hexoflat/engine';"],
    [
      'alias',
      'no-restricted-imports',
      "import { useHeroStore } from '@/stores/hero-store';\nuseHeroStore;",
    ],
    [
      'built package file',
      'no-restricted-imports',
      "import { moveHero } from '../../dist/world/hero-presence';\nmoveHero;",
    ],
  ])('REQ-BOARD-DEP-01 rejects a %s', async (_form, rule, code) => {
    expect(await boundaryErrors(CORE_FILE, code)).toContain(rule);
  });

  it.each([...CORE, 'boards/cell-key.ts', 'boards/board-queries.ts'])(
    'REQ-BOARD-DEP-01 guards %s',
    async (file) => {
      expect(await boundaryErrors(file, "export * from '@hexoflat/engine';")).toEqual([
        'no-restricted-imports',
      ]);
    },
  );

  it('REQ-BOARD-DEP-01 rejects the rules of a cell type', async () => {
    expect(await boundaryErrors(CORE_FILE, "export * from './terrain';")).toEqual([
      'import-x/no-restricted-paths',
    ]);
  });
});

describe('REQ-BOARD-DEP-02 the boards folder is not the core', () => {
  it.each(['board-rows', 'board-symbols', 'board-document'])(
    'REQ-BOARD-DEP-02 rejects ./%s',
    async (name) => {
      expect(await boundaryErrors(CORE_FILE, `export * from './${name}';`)).toEqual([
        'import-x/no-restricted-paths',
      ]);
    },
  );
});

describe('REQ-BOARD-DEP-03 a core file uses the core', () => {
  it.each(['./board-seams', './board-queries', './cell-type', 'zod'])(
    'REQ-BOARD-DEP-03 accepts %s',
    async (name) => {
      expect(await boundaryErrors(CORE_FILE, `export * from '${name}';`)).toEqual([]);
    },
  );
});

describe('REQ-BOARD-DEP-04 building a board loads only the core', () => {
  it('REQ-BOARD-DEP-04 the import graph holds the core, its temporary exceptions and zod', () => {
    const graph = importGraphFrom(MODEL);

    expect(new Set([...graph.keys(), ...[...graph.values()].flat()])).toEqual(
      new Set([...CORE, ...TEMPORARY, 'zod']),
    );
  });
});
