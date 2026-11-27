import { describe, expect, it } from 'vitest';
import enUi from '@/locales/en/ui.json';
import ukUi from '@/locales/uk/ui.json';
import enDevBoard from '@/locales/en/dev-board.json';
import ukDevBoard from '@/locales/uk/dev-board.json';
import { collectUiTemplateKeys, getByPath } from './locale-keys';

describe('ui locale completeness', () => {
  const keys = collectUiTemplateKeys();

  it('finds the keys used by settings-overlay.vue', () => {
    expect(keys).toEqual(
      expect.arrayContaining([
        'settings.title',
        'settings.close',
        'settings.showHeroMoveTrail',
        'settings.language',
      ]),
    );
  });

  it.each(keys)('"%s" has a translation in the en and uk UI catalogs', (key) => {
    expect(getByPath({ ...enUi, devBoard: enDevBoard }, key), `missing in en: ${key}`).toEqual(
      expect.any(String),
    );
    expect(getByPath({ ...ukUi, devBoard: ukDevBoard }, key), `missing in uk: ${key}`).toEqual(
      expect.any(String),
    );
  });
});
