import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const REPO = fileURLToPath(new URL('../../../../', import.meta.url));
const ROOTS = ['packages/engine/src', 'apps/web/src', 'apps/api/src'];
const TEST_FILE = /\.(test|spec)\.ts$|-test-setup\.ts$|-setup\.ts$|[\\/]test-support[\\/]/;
const IMPORT = /from '[^']*item-token-test-setup'/;

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.(ts|vue)$/.test(name) ? [path] : [];
  });
}

const FILES = ROOTS.flatMap((root) => sources(join(REPO, root))).map((path) => ({
  name: relative(REPO, path),
  text: readFileSync(path, 'utf8'),
}));

describe('item token test setup stays out of production', () => {
  it('the helper lives in test setup and the old module is gone', () => {
    expect(existsSync(join(REPO, 'packages/engine/src/tokens/item-token-test-setup.ts'))).toBe(
      true,
    );
    expect(existsSync(join(REPO, 'packages/engine/src/inventory/upcast-item-tokens.ts'))).toBe(
      false,
    );
  });

  it('the scan finds the test files that use the helper', () => {
    const users = FILES.filter(({ text }) => IMPORT.test(text)).map(({ name }) => name);
    expect(users.length).toBeGreaterThan(20);
  });

  it('no production file imports the helper', () => {
    const offenders = FILES.filter(({ name, text }) => !TEST_FILE.test(name) && IMPORT.test(text));
    expect(offenders.map(({ name }) => name)).toEqual([]);
  });
});
