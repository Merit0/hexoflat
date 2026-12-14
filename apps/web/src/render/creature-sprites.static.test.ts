import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BATTLE_CREATURES } from '@hexoflat/engine/battle/battle-catalogue';
import { CONTENT } from '@hexoflat/engine/content/content-map';

const ROOT = resolve(__dirname, '..');
const DRAWING_DIRS = ['render', 'a-game-scenes/map-scene/components/battle'];

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.(ts|vue)$/.test(name) && !/\.(test|spec)\.ts$/.test(name) ? [path] : [];
  });
}

const FILES = DRAWING_DIRS.flatMap((dir) => sources(resolve(ROOT, dir))).map((path) => ({
  name: relative(ROOT, path),
  text: readFileSync(path, 'utf8'),
}));

const ENEMY_DEFS = Object.values(BATTLE_CREATURES).filter((def) => def.behaviour !== 'hero');
const ENEMY_KEYS = ['skeletor', 'SKELETOR', ...ENEMY_DEFS.flatMap((def) => [def.id, def.token])];
const ENEMY_SPRITES = ENEMY_DEFS.flatMap((def) => {
  const entry = (
    CONTENT as Readonly<Record<string, { spritePath?: string; remainsSpritePath?: string }>>
  )[def.token];
  return [entry?.spritePath, entry?.remainsSpritePath].filter((path): path is string => !!path);
});

describe('REQ-BT-20 the web draws enemies from their token type', () => {
  it('REQ-BT-20 the scan sees the creature sprite module', () => {
    expect(FILES.map((file) => file.name)).toContain('render/creature-sprites.ts');
  });

  it('REQ-BT-20 no drawing code names an enemy kind or token key', () => {
    const offenders = FILES.filter(({ text }) =>
      ENEMY_KEYS.some((key) => text.includes(`'${key}'`) || text.includes(`.${key}`)),
    ).map((file) => file.name);
    expect(offenders).toEqual([]);
  });

  it('REQ-BT-20 no drawing code holds an enemy sprite path', () => {
    const offenders = FILES.filter(({ text }) =>
      ENEMY_SPRITES.some((path) => text.includes(path)),
    ).map((file) => file.name);
    expect(offenders).toEqual([]);
  });
});
