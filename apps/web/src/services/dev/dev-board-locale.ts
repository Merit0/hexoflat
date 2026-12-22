import { useI18n } from 'vue-i18n';
import {
  boardRejectionCodeSchema,
  type BoardRejectionCode,
} from '@hexoflat/engine/board-setup/pipeline/generation-diagnostics';
import en from '@/locales/en/dev-board.json';
import uk from '@/locales/uk/dev-board.json';

const messages = { en: { devBoard: en }, uk: { devBoard: uk } };

export function useDevBoardLocale() {
  return useI18n({ useScope: 'local', messages });
}

export function boardRejectionKey(code: BoardRejectionCode): string {
  return `devBoard.diagnostics.reasons.${code}`;
}

export function boardRejectionLocaleKeys(): string[] {
  return boardRejectionCodeSchema.options.map(boardRejectionKey);
}
