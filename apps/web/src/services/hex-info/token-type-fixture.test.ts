import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type * as Catalogue from '@hexoflat/engine/content/boards/board-catalogue';
import type * as ContentMap from '@hexoflat/engine/content/content-map';
import { contentKey } from '@hexoflat/engine/content/content-keys';
import {
  FIXTURE_TOKEN_KEY,
  FIXTURE_TOKEN_MESSAGES,
  FIXTURE_TOKEN_TITLE,
} from '@hexoflat/engine/content/boards/token-type-fixtures';
import { HexObjectFactory } from '@hexoflat/engine/factory/hex-object-factory';
import { i18n } from '@/i18n';
import { collectContentLocaleKeys, getByPath } from '@/i18n/locale-keys';
import { buildHexInfo } from './build-hex-info';
import { fixtureTokenId } from '@hexoflat/engine/boards/token-ids-test-setup';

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

const AT = { columnIndex: 0, rowIndex: 0 };

function fixtureObject() {
  return HexObjectFactory.create(
    fixtureTokenId(contentKey(FIXTURE_TOKEN_KEY), AT),
    contentKey(FIXTURE_TOKEN_KEY),
  );
}

function shippedContentText(locale: 'en' | 'uk', key: string): unknown {
  const path = resolve(__dirname, `../../locales/${locale}/content.json`);
  return getByPath(JSON.parse(readFileSync(path, 'utf8')), key);
}

describe('content token hover card localization', () => {
  afterEach(() => {
    i18n.global.locale.value = 'en';
  });

  it('REQ-TOK-04 without its strings the content locale check lists the missing name', () => {
    expect(collectContentLocaleKeys()).toContain(FIXTURE_TOKEN_TITLE);
    expect(shippedContentText('en', FIXTURE_TOKEN_TITLE)).toBeUndefined();
    expect(shippedContentText('uk', FIXTURE_TOKEN_TITLE)).toBeUndefined();
  });

  it.each(['en', 'uk'] as const)('REQ-TOK-02 the hover card shows the %s name', (locale) => {
    i18n.global.mergeLocaleMessage(locale, structuredClone(FIXTURE_TOKEN_MESSAGES[locale]));
    i18n.global.locale.value = locale;
    const view = buildHexInfo(
      fixtureObject(),
      'Structure',
      (key) => i18n.global.t(key),
      (key) => i18n.global.te(key),
    );

    expect(view.key).toBe(FIXTURE_TOKEN_KEY);
    expect(view.title).toBe(FIXTURE_TOKEN_MESSAGES[locale].content.testHeavenGate.title);
    expect(view.subtitle).toBe(FIXTURE_TOKEN_MESSAGES[locale].content.testHeavenGate.subtitle);
  });
});
