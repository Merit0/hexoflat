<template>
  <div class="token-action" :style="{ transform: `translate(${position.x}px, ${position.y}px)` }">
    <button
      class="act"
      type="button"
      data-testid="tool-action-button"
      :data-action="action"
      @click="emit('act')"
    >
      {{ label }}
    </button>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import type { TokenAction } from '@hexoflat/engine/token-interaction/analyse-interaction';
import { calcHexPixelPosition } from '@hexoflat/engine/utils/hex-utils';

const props = defineProps<{
  action: TokenAction | 'USE';
  cell: Readonly<IHexCoordinates>;
  tileWidth: number;
  tileHeight: number;
}>();
const emit = defineEmits<{ act: [] }>();
const { t } = useI18n();

const labels = computed<Record<typeof props.action, string>>(() => ({
  ENTER: t('itemTooltip.capability.enter'),
  USE: t('tool.use'),
}));
const label = computed(() => labels.value[props.action]);
const position = computed(() =>
  calcHexPixelPosition({ coordinates: props.cell }, props.tileWidth, props.tileHeight),
);
</script>

<style scoped>
.token-action {
  position: absolute;
  z-index: 121;
  width: var(--hex-tile-width);
  height: var(--hex-tile-height);
  pointer-events: none;
}

.act {
  position: absolute;
  top: 50%;
  left: 50%;
  height: 18px;
  padding: 0 4px;
  border: 1px solid rgba(255, 255, 255, 0.22);
  border-radius: 999px;
  background: rgba(0, 0, 0, 0.55);
  color: #f2e9d3;
  font-size: min(9px, calc(var(--hex-tile-width) * 0.17));
  font-weight: 900;
  line-height: 1;
  white-space: nowrap;
  transform: translate(-50%, -50%);
  cursor: pointer;
  pointer-events: auto;
  animation: after-tool-arrives 0s var(--tool-glide) backwards;
}

@keyframes after-tool-arrives {
  from {
    visibility: hidden;
  }
}

.act:hover {
  background: rgba(0, 0, 0, 0.7);
}
</style>
