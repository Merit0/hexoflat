<template>
  <div
    class="tool-hex"
    data-testid="tool-hex-tile"
    :data-tool-id="toolId"
    :data-cell="coordinateKey(cell)"
    :style="{ transform: `translate(${position.x}px, ${position.y}px)` }"
  >
    <div class="tool-icon" :class="{ 'is-flipped': isLeftOfHero }" :style="iconStyle"></div>
    <button
      class="put-back"
      type="button"
      data-testid="tool-hide-button"
      :aria-label="t('tool.putBack')"
      @click="emit('put-back')"
    >
      -
    </button>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { getPrototype } from '@hexoflat/engine';
import { contentKey } from '@hexoflat/engine/content/content-keys';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import { calcHexPixelPosition, coordinateKey } from '@hexoflat/engine/utils/hex-utils';

const props = defineProps<{
  toolId: string;
  kind: string;
  cell: Readonly<IHexCoordinates>;
  hero: Readonly<IHexCoordinates> | null;
  tileWidth: number;
  tileHeight: number;
}>();
const emit = defineEmits<{ 'put-back': [] }>();
const { t } = useI18n();

const pixelOf = (coordinates: Readonly<IHexCoordinates>) =>
  calcHexPixelPosition({ coordinates }, props.tileWidth, props.tileHeight);
const position = computed(() => pixelOf(props.cell));
const isLeftOfHero = computed(() => !!props.hero && position.value.x < pixelOf(props.hero).x);
const iconStyle = computed(() => ({
  backgroundImage: `url("${getPrototype(contentKey(props.kind)).spritePath}")`,
}));
</script>

<style scoped>
.tool-hex {
  position: absolute;
  z-index: 120;
  display: grid;
  place-items: center;
  width: var(--hex-tile-width);
  height: var(--hex-tile-height);
  clip-path: var(--hex-clip-path);
  background: url('/hex-assets/hex-tools/tool-frame-hex.png') center / cover no-repeat;
  pointer-events: auto;
  transition: transform 120ms linear;
}

.tool-icon {
  position: absolute;
  inset: 0;
  background: center / 100% no-repeat;
  pointer-events: none;
}

.tool-icon.is-flipped {
  transform: scaleX(-1);
}

.put-back {
  position: relative;
  width: 18px;
  height: 18px;
  padding: 0;
  border: 1px solid rgba(255, 255, 255, 0.22);
  border-radius: 999px;
  background: rgba(0, 0, 0, 0.55);
  color: #f2e9d3;
  font-size: 9px;
  font-weight: 900;
  line-height: 1;
  cursor: pointer;
}

.put-back:hover {
  background: rgba(0, 0, 0, 0.7);
}
</style>
