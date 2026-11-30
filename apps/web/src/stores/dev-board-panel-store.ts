import { defineStore } from 'pinia';

const COLLAPSED_STORAGE_KEY = 'hexoflat:dev-board-panel:collapsed';

function readCollapsed(): boolean {
  try {
    return localStorage.getItem(COLLAPSED_STORAGE_KEY) !== 'false';
  } catch {
    return true;
  }
}

function writeCollapsed(collapsed: boolean): void {
  try {
    localStorage.setItem(COLLAPSED_STORAGE_KEY, String(collapsed));
  } catch {
    return;
  }
}

export const useDevBoardPanelStore = defineStore('dev-board-panel-store', {
  state: () => ({
    isCollapsed: readCollapsed(),
    showWholeBoard: false,
    highlightedCellKeys: [] as string[],
  }),
  actions: {
    toggleCollapsed() {
      this.isCollapsed = !this.isCollapsed;
      writeCollapsed(this.isCollapsed);
    },
    toggleShowWholeBoard() {
      this.showWholeBoard = !this.showWholeBoard;
    },
    setHighlightedCellKeys(keys: readonly string[]) {
      this.highlightedCellKeys = [...keys];
    },
  },
});
