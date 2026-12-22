import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type * as Catalogue from '@hexoflat/engine/content/boards/board-catalogue';
import type * as ContentMap from '@hexoflat/engine/content/content-map';
import { FIXTURE_TOKEN_TITLE } from '@hexoflat/engine/content/boards/token-type-fixtures';
import { collectContentLocaleKeys, getByPath } from './locale-keys';

vi.mock('@hexoflat/engine/content/content-map', async (importOriginal) => {
  const original = await importOriginal<typeof ContentMap>();
  const { contentWithFixtureToken } =
    await import('@hexoflat/engine/content/boards/token-type-fixtures');
  return { ...original, CONTENT: contentWithFixtureToken(original.CONTENT) };
});

vi.mock('@hexoflat/engine/content/boards/board-catalogue', async (importOriginal) => {
  const original = await importOriginal<typeof Catalogue>();
  const { withTokenTypeFixture } =
    await import('@hexoflat/engine/content/boards/token-type-fixtures');
  return { ...original, BOARD_CATALOGUE: withTokenTypeFixture(original.BOARD_CATALOGUE, original) };
});

function shippedContentText(locale: 'en' | 'uk', key: string): unknown {
  const path = resolve(__dirname, `../locales/${locale}/content.json`);
  return getByPath(JSON.parse(readFileSync(path, 'utf8')), key);
}

describe('content token localization', () => {
  it('REQ-TOK-04 without its strings the content locale check lists the missing name', () => {
    expect(collectContentLocaleKeys()).toContain(FIXTURE_TOKEN_TITLE);
    expect(shippedContentText('en', FIXTURE_TOKEN_TITLE)).toBeUndefined();
    expect(shippedContentText('uk', FIXTURE_TOKEN_TITLE)).toBeUndefined();
  });
});
