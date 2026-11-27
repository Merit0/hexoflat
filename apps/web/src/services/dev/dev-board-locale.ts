import { useI18n } from 'vue-i18n';
import en from '@/locales/en/dev-board.json';
import uk from '@/locales/uk/dev-board.json';

const messages = { en: { devBoard: en }, uk: { devBoard: uk } };

export function useDevBoardLocale() {
  return useI18n({ useScope: 'local', messages });
}
