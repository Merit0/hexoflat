import { defineComponent, h } from 'vue';
import { isWalkableFloor } from '@hexoflat/engine/boards/resolved-cell';
import BoardPanel from './dev-board-panel.vue';

export type IsWalkableFloor = typeof isWalkableFloor;

export const DevBoardPanel = defineComponent({
  setup: () => () => h(BoardPanel, { isWalkableFloor }),
});

export { default as StaticBoardCoordinatesOverlay } from './static-board-coordinates-overlay.vue';
export { default as StaticBoardEditorPanel } from './static-board-editor-panel.vue';
export { useStaticBoardEditorStore } from '@/stores/static-board-editor-store';
