<template>
  <div class="token-action">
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
import type { TokenAction } from '@hexoflat/engine/enums/hex-action-type';

const props = defineProps<{
  action: TokenAction | 'USE';
}>();
const emit = defineEmits<{ act: [] }>();
const { t } = useI18n();

const labels = computed<Record<typeof props.action, string>>(() => ({
  ENTER: t('itemTooltip.capability.enter'),
  TAKE: t('itemTooltip.capability.pickup'),
  OPEN: t('itemTooltip.capability.open'),
  CUT: t('itemTooltip.capability.cut'),
  MINE: t('itemTooltip.capability.mine'),
  USE: t('tool.use'),
}));
const label = computed(() => labels.value[props.action]);
</script>

<style scoped>
.token-action {
  position: absolute;
  inset: 0;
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
}

.act:hover {
  background: rgba(0, 0, 0, 0.7);
}
</style>
