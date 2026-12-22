import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { HEXOBJECT_KEYS } from '../../registry/hexobjects-registry';

const SOURCE_ROOT = new URL('../..', import.meta.url);
const KEY_VALUES: readonly string[] = Object.values(HEXOBJECT_KEYS);

function sourceFiles(folder: string, pick: (name: string) => boolean): string[] {
  return readdirSync(new URL(folder, SOURCE_ROOT))
    .filter((name) => name.endsWith('.ts') && !name.includes('.test.') && pick(name))
    .map((name) => `${folder}${name}`);
}

function keyLiterals(path: string): string[] {
  const source = readFileSync(new URL(path, SOURCE_ROOT), 'utf8');
  return [
    ...(source.includes('HEXOBJECT_KEYS') ? ['HEXOBJECT_KEYS'] : []),
    ...KEY_VALUES.filter((key) => source.includes(`'${key}'`)).map((key) => `'${key}'`),
  ];
}

describe('REQ-GEN-KEY-01: token keys live in board data, not in piece or delve world code', () => {
  it('pieces and delve world files name no token key', () => {
    const files = [
      ...sourceFiles('board-creator/pieces/', () => true),
      ...sourceFiles('world/', (name) => name.startsWith('delve-') && !name.includes('test-setup')),
      'delves/delve-level-keys.ts',
    ];
    const found = Object.fromEntries(
      files
        .map((path): [string, string[]] => [path, keyLiterals(path)])
        .filter(([, keys]) => keys.length > 0),
    );
    expect(found).toEqual({});
  });
});
