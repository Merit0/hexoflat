<template>
  <div class="world-board">
    <div ref="containerRef" class="hex-map" data-testid="hex-map">
      <canvas
        ref="boardCanvasRef"
        class="hex-board-canvas"
        data-testid="hex-board-canvas"
        :data-ready="isBoardReady ? '1' : undefined"
      />

      <div v-if="activeDelveLevel" class="delve-level" data-testid="delve-level">
        {{ t('delve.level', { n: activeDelveLevel.number, total: activeDelveLevel.total }) }}
      </div>

      <board-overlay-layer data-testid="hex-map-inner" :camera="camera" :frame-rect="frameRect">
        <tool-hex-tile
          v-if="shownTool"
          v-bind="shownTool"
          :class="{ 'has-action': offered }"
          :sprite="shownSprite"
          :hero="heroCell"
          :tile-width="screenTileSize.w"
          :tile-height="screenTileSize.h"
          @put-back="ring.putBack"
        />
        <token-action-button
          v-if="shownTool && offered"
          :key="offered.targetId"
          :action="offered.action"
          :cell="shownTool.cell"
          :tile-width="screenTileSize.w"
          :tile-height="screenTileSize.h"
          @act="interact"
        />
        <component
          :is="editor?.StaticBoardCoordinatesOverlay"
          v-if="editor?.store.isEditing && snapshot"
          :cells="snapshot.cells"
          :tile-width="screenTileSize.w"
          :tile-height="screenTileSize.h"
        />
      </board-overlay-layer>
      <effort-step-panel />
    </div>
    <component :is="editor?.StaticBoardEditorPanel" v-if="editor?.store.isEditing" />
  </div>
</template>
<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, toRef } from 'vue';
import { useI18n } from 'vue-i18n';
import { useWorldCellClick } from '@/composables/use-board-crossing';
import { useHandSlots } from '@/composables/use-hand-slots';
import { askEffortStep } from '@/composables/use-effort-step';
import { heroCellOn, type BoardSnapshot, type ReachTree } from '@/services/world/board-snapshot';
import { tileWorldCenter, worldToScreen, type BoardFrame } from '@/render/board-camera';
import { activeDelveLevel } from '@/services/delves/delve-projection';
import { itemLook } from '@/render/token-look';
import { useHexBoard } from '@/render/use-hex-board';
import { useBoardCamera } from '@/composables/use-board-camera';
import { getActivePinia } from 'pinia';
import { useHeroStore } from '@/stores/hero-store';
import BoardOverlayLayer from '@/components/gui/board/board-overlay-layer.vue';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import { useToolRing } from '@/tool-ring/tool-ring';
import { useToolRingInput } from '@/tool-ring/use-tool-ring-input';
import ToolHexTile from '@/tool-ring/tool-hex-tile.vue';
import TokenActionButton from '@/token-interaction/token-action-button.vue';
import { useTokenInteraction } from '@/token-interaction/use-token-interaction';
import EffortStepPanel from './effort-step-panel.vue';

const props = defineProps<{
  stageElement: HTMLElement | null;
  snapshot: BoardSnapshot | null;
  referenceFrame: BoardFrame | null;
}>();
const { t } = useI18n();
const hero = useHeroStore();
const requestStep = useWorldCellClick(askEffortStep);
const ring = useToolRing();
const { shown: shownTool } = ring;
const { offered, interact } = useTokenInteraction({
  tool: shownTool,
  tokens: computed(() => props.snapshot?.tokens ?? []),
});
const handSlots = useHandSlots();
const shownSprite = computed(() => {
  const token = handSlots.value.find(({ id }) => id === shownTool.value?.toolId);
  return token ? itemLook(token).sprite : null;
});
const heroCell = computed(() => heroCellOn(props.snapshot));
const NO_REACH: ReachTree = new Map();
const drawnBoard = computed(() =>
  props.snapshot && shownTool.value ? { ...props.snapshot, reach: NO_REACH } : props.snapshot,
);

function clickCell(at: IHexCoordinates) {
  if (shownTool.value) ring.aim(at);
  else void requestStep(at);
}

type EditorModule = typeof import('./dev-board-bridge');
const editor = shallowRef<{
  StaticBoardEditorPanel: EditorModule['StaticBoardEditorPanel'];
  StaticBoardCoordinatesOverlay: EditorModule['StaticBoardCoordinatesOverlay'];
  store: ReturnType<EditorModule['useStaticBoardEditorStore']>;
}>();
if (import.meta.env.DEV && import.meta.env.VITE_E2E_HOOKS !== 'true') {
  const pinia = getActivePinia();
  let unmounted = false;
  onBeforeUnmount(() => {
    unmounted = true;
  });
  onMounted(async () => {
    const { StaticBoardEditorPanel, StaticBoardCoordinatesOverlay, useStaticBoardEditorStore } =
      await import('./dev-board-bridge');
    if (unmounted) return;
    editor.value = {
      StaticBoardEditorPanel,
      StaticBoardCoordinatesOverlay,
      store: useStaticBoardEditorStore(pinia),
    };
  });
}

const boardCanvasRef = ref<HTMLCanvasElement | null>(null);
const firstFramePresented = ref(false);
const isBoardReady = computed(() => firstFramePresented.value && props.snapshot !== null);
const { containerRef, canvasSize, frameRect, camera, screenTileSize } = useBoardCamera(
  computed(() => props.referenceFrame),
  heroCell,
  toRef(props, 'stageElement'),
);

useToolRingInput({
  ring,
  surface: containerRef,
  centreOf: (cell) => worldToScreen(camera.value, tileWorldCenter(cell)),
});

useHexBoard({
  canvasRef: boardCanvasRef,
  canvasSize,
  camera,
  snapshot: drawnBoard,
  availableWill: computed(() => hero.knowledge?.current ?? 0),
  costLabel: (cost) => t('hexInfo.will', { n: cost }),
  onCellClick: (coordinates) => {
    const store = editor.value?.store;
    if (store?.isEditing) store.selectHex(coordinates);
    else clickCell(coordinates);
  },
  onCellHover: ring.aim,
  onBoardReady: () => {
    firstFramePresented.value = true;
  },
});

defineExpose({ camera, canvasSize, isBoardReady });
</script>
<style scoped>
.world-board {
  width: 100%;
  height: 100%;
}
.hex-map {
  --tool-glide: 120ms;

  position: relative;
  width: 100%;
  height: 100%;

  background-image: url('/board-assets/dark-board-stones.png');
  background-size: cover;
  background-position: center;
  background-repeat: no-repeat;
  background-attachment: fixed;

  overflow: hidden;
}

.hex-board-canvas {
  position: absolute;
  top: 0;
  left: 0;
  display: block;
}
.has-action :deep([data-testid='tool-hide-button']) {
  visibility: hidden;
  transition: visibility 0s var(--tool-glide);
}
.delve-level {
  position: absolute;
  inset: 12px auto auto 12px;
  z-index: 1;
  padding: 6px 10px;
  border: 1px solid #3a3226;
  border-radius: 8px;
  background: #0e0c09;
  color: #f2e6cf;
  font-size: 0.875rem;
  pointer-events: none;
}
</style>
