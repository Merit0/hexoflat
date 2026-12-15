<template>
  <div
    ref="pane"
    class="battle-board"
    data-testid="battle-board"
    :data-ready="ready"
    :data-animating="animating"
    @pointerleave="
      emit('hex-hover', null);
      emit('hex-pointer', null, null);
    "
  >
    <canvas ref="canvas" class="battle-board__canvas" />
    <battle-banner v-if="banner" class="battle-board__banner" v-bind="banner" />
    <slot />
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import type { DomainEvent } from '@hexoflat/engine/commands/types';
import BattleBanner from '@/components/battle/battle-banner.vue';
import type { BattleBannerProps } from '@/render/battle/battle-banner';
import { useBattleBoard, type BattleBoardScene } from '@/render/battle/use-battle-board';
import type { BattleOverlayModel } from '@/render/battle/battle-overlay-model';
import type { BattleMovePreview } from '@/composables/battle-board-tap';
import type { TileAnchor } from '@/render/layers/tiles-layer';
import type { BoardCamera, BoardFrame } from '@/render/board-camera';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';

const props = defineProps<{
  scene: BattleBoardScene;
  overlay: BattleOverlayModel;
  preview?: BattleMovePreview | null;
  referenceFrame?: BoardFrame | null;
  banner?: BattleBannerProps | null;
  takeEvents?: () => DomainEvent[];
}>();

const emit = defineEmits<{
  'hex-tap': [hex: IHexCoordinates];
  'hex-hover': [hex: IHexCoordinates | null];
  'hex-pointer': [hex: IHexCoordinates | null, anchor: TileAnchor | null];
  animating: [busy: boolean];
  camera: [camera: BoardCamera];
}>();

const pane = ref<HTMLElement | null>(null);
const canvas = ref<HTMLCanvasElement | null>(null);
const ready = ref(false);
const animating = ref(false);

useBattleBoard({
  pane,
  canvas,
  scene: computed(() => props.scene),
  overlay: computed(() => props.overlay),
  preview: computed(() => props.preview ?? null),
  referenceFrame: computed(() => props.referenceFrame ?? null),
  onReady: () => {
    ready.value = true;
  },
  onHexTap: (hex) => emit('hex-tap', hex),
  onHexHover: (hex) => emit('hex-hover', hex),
  onHexPointer: (hex, anchor) => emit('hex-pointer', hex, anchor),
  takeEvents: () => props.takeEvents?.() ?? [],
  onCamera: (camera) => emit('camera', camera),
  onAnimating: (busy) => {
    animating.value = busy;
    emit('animating', busy);
  },
});
</script>

<style scoped>
.battle-board {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  background: #0f0e12;
}

.battle-board__canvas {
  display: block;
  width: 100%;
  height: 100%;
}

.battle-board__banner {
  position: absolute;
  top: 12px;
  left: 50%;
  transform: translateX(-50%);
}
</style>
