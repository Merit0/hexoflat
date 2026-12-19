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
        <component
          :is="StaticBoardCoordinatesOverlay"
          v-if="StaticBoardCoordinatesOverlay && staticBoardEditorStore?.isEditing && snapshot"
          :cells="snapshot.cells"
          :tile-width="screenTileSize.w"
          :tile-height="screenTileSize.h"
        />
      </board-overlay-layer>
      <effort-step-panel />
    </div>
    <component
      :is="StaticBoardEditorPanel"
      v-if="StaticBoardEditorPanel && staticBoardEditorStore?.isEditing"
    />
  </div>
</template>
<script setup lang="ts">
import { computed, defineAsyncComponent, ref, toRef } from 'vue';
import { useI18n } from 'vue-i18n';
import { useWorldCellClick } from '@/composables/use-board-crossing';
import { askEffortStep } from '@/composables/use-effort-step';
import type { BoardSnapshot } from '@/services/world/board-snapshot';
import type { BoardFrame } from '@/render/board-camera';
import { activeDelveLevel } from '@/services/delves/delve-projection';
import { useHexBoard } from '@/render/use-hex-board';
import { useBoardCamera } from '@/composables/use-board-camera';
import { useStaticBoardEditorStore } from '@/stores/static-board-editor-store';
import { useHeroStore } from '@/stores/hero-store';
import { useBattleStore } from '@/stores/battle-store';
import BoardOverlayLayer from '@/components/gui/board/board-overlay-layer.vue';
import EffortStepPanel from './effort-step-panel.vue';

const props = defineProps<{
  stageElement: HTMLElement | null;
  snapshot: BoardSnapshot | null;
  referenceFrame: BoardFrame | null;
}>();
const { t } = useI18n();
const hero = useHeroStore();
const battle = useBattleStore();
const requestStep = useWorldCellClick(askEffortStep);
const SHOW_DEV_TOOLS = import.meta.env.DEV && import.meta.env.VITE_E2E_HOOKS !== 'true';
const StaticBoardEditorPanel = SHOW_DEV_TOOLS
  ? defineAsyncComponent(() => import('./static-board-editor-panel.vue'))
  : null;
const StaticBoardCoordinatesOverlay = SHOW_DEV_TOOLS
  ? defineAsyncComponent(() => import('./static-board-coordinates-overlay.vue'))
  : null;
const staticBoardEditorStore = SHOW_DEV_TOOLS ? useStaticBoardEditorStore() : null;

const boardCanvasRef = ref<HTMLCanvasElement | null>(null);
const firstFramePresented = ref(false);
const isBoardReady = computed(() => firstFramePresented.value && props.snapshot !== null);
const { containerRef, canvasSize, frameRect, camera, screenTileSize } = useBoardCamera(
  computed(() => props.referenceFrame),
  computed(() => props.snapshot?.heroCoordinates ?? null),
  toRef(props, 'stageElement'),
);

useHexBoard({
  canvasRef: boardCanvasRef,
  canvasSize,
  camera,
  snapshot: computed(() => props.snapshot),
  availableWill: computed(() => (battle.inBattle ? null : (hero.knowledge?.current ?? null))),
  costLabel: (cost) => t('world.moveCost', { cost }),
  onCellClick: (coordinates) => {
    if (staticBoardEditorStore?.isEditing) staticBoardEditorStore.selectHex(coordinates);
    else void requestStep(coordinates);
  },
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
