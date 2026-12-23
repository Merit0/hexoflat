import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const REPO = fileURLToPath(new URL('../../../../', import.meta.url));
const ROOTS = ['packages/engine/src', 'apps/web/src', 'apps/api/src'];
const TEST_FILE = /\.(test|spec)\.ts$|-test-setup\.ts$|[\\/]test-support[\\/]/;
const FALLBACKS: readonly [string, RegExp][] = [
  ['cell and key id', /\$\{coordinateKey\([^)]*\)\}:\$\{[\w.]*[kK]ey\}/],
  ['default id from a cell', /\bid\s*=\s*`\$\{coordinateKey\(/],
  ['fixed battle board', /BATTLE_BOARD_ID|(?:drawnTokenId|playTokenId)\(\s*['"`]battle['"`]/],
];

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) return entry === 'node_modules' ? [] : sourceFiles(path);
    return /\.(ts|vue)$/.test(entry) && !TEST_FILE.test(path) ? [path] : [];
  });
}

describe('REQ-ID-02 no coordinate-and-key id fallback', () => {
  it('REQ-ID-02 the source has no cell-and-key fallback and no fixed battle prefix', () => {
    const found = ROOTS.flatMap((root) => sourceFiles(join(REPO, root))).flatMap((path) => {
      const text = readFileSync(path, 'utf8');
      return FALLBACKS.filter(([, pattern]) => pattern.test(text)).map(
        ([name]) => `${relative(REPO, path)}: ${name}`,
      );
    });
    expect(found).toEqual([]);
  });
});
