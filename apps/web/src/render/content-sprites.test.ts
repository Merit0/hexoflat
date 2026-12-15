import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CONTENT } from '@hexoflat/engine';

const PUBLIC_DIR = resolve(__dirname, '../../public');

describe('REQ-TOK-04 every token type sprite in content has a file', () => {
  const sprites = Object.entries(CONTENT).flatMap(([key, { spritePath }]) =>
    spritePath ? [[key, spritePath] as const] : [],
  );

  it.each(sprites)('REQ-TOK-04 %s sprite %s exists under public', (_key, spritePath) => {
    expect(existsSync(resolve(PUBLIC_DIR, `.${spritePath}`))).toBe(true);
  });
});
