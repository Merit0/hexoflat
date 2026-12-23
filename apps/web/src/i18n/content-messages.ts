import { i18n } from './index';
import { toPseudoLocale } from './pseudo-locale';

let loading: Promise<void> | null = null;

export function loadContentMessages(): Promise<void> {
  loading ??= Promise.all([
    import('@/locales/en/content.json'),
    import('@/locales/uk/content.json'),
  ]).then(([en, uk]) => {
    i18n.global.mergeLocaleMessage('en', en.default);
    i18n.global.mergeLocaleMessage('uk', uk.default);
    if (import.meta.env.DEV) {
      i18n.global.mergeLocaleMessage('qa-pseudo', toPseudoLocale(en.default));
    }
  });
  return loading;
}
