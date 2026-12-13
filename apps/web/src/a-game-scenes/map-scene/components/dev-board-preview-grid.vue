<template>
  <div
    class="preview-grid"
    :style="{ '--columns': map.width * 2 + 1 }"
    data-testid="dev-preview-grid"
  >
    <button
      v-for="tile in map.tiles"
      :key="coordinateKey(tile.coordinates)"
      type="button"
      class="preview-grid__hex"
      :class="{
        'preview-grid__hex--blocked':
          tile.movementBlocked || tokenOn(map, tile)?.collision === EHexCollision.SOLID,
        'preview-grid__hex--water': tile.terrain === 'water',
        'preview-grid__hex--object': tile.tokenId && !tile.movementBlocked,
        'preview-grid__hex--highlighted': highlights.has(coordinateKey(tile.coordinates)),
      }"
      :style="{
        gridColumn: `${tile.coordinates.columnIndex * 2 + (tile.coordinates.rowIndex % 2) + 1} / span 2`,
        gridRow: tile.coordinates.rowIndex + 1,
      }"
      :aria-label="t('devBoard.preview.hex', { hex: coordinateKey(tile.coordinates) })"
      :aria-pressed="
        selected !== null && coordinateKey(selected) === coordinateKey(tile.coordinates)
      "
      :data-testid="`dev-preview-hex-${coordinateKey(tile.coordinates)}`"
      @click="$emit('select', tile.coordinates)"
    />
  </div>
</template>

<script setup lang="ts">
import { tokenOn } from '@hexoflat/engine/world/token-commands';
import { EHexCollision } from '@hexoflat/engine/abstraction/hexobject-abstraction';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import type HexMapModel from '@hexoflat/engine/map/models/hex-map-model';
import { coordinateKey } from '@hexoflat/engine/utils/hex-utils';
import { useDevBoardLocale } from '@/services/dev/dev-board-locale';

defineProps<{
  map: HexMapModel;
  highlights: ReadonlySet<string>;
  selected: IHexCoordinates | null;
}>();
defineEmits<{ select: [coordinates: IHexCoordinates] }>();
const { t } = useDevBoardLocale();
</script>

<style scoped>
.preview-grid {
  display: grid;
  grid-template-columns: repeat(var(--columns), minmax(0, 1fr));
  margin-block: 4px;
}

.preview-grid__hex {
  aspect-ratio: 1.15;
  width: calc(100% - 1px);
  padding: 0;
  border: 0;
  border-radius: 0;
  background: #878681;
  clip-path: polygon(25% 0, 75% 0, 100% 50%, 75% 100%, 25% 100%, 0 50%);
}

.preview-grid__hex--blocked {
  background: #4e525b;
}

.preview-grid__hex--water {
  background: #507b9e;
}

.preview-grid__hex--object {
  background: #b09060;
}

.preview-grid__hex--highlighted,
.preview-grid__hex:is(:hover, :focus-visible, [aria-pressed='true']) {
  background: #ebc685;
}
</style>
