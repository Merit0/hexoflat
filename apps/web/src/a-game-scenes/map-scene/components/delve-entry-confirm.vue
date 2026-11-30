<template>
  <div v-if="delveEntryQuestion" class="delve-entry" role="alertdialog" data-testid="delve-entry">
    <p class="delve-entry__text" data-testid="delve-entry-question">
      {{
        t('delve.confirm.question', {
          will: delveEntryQuestion.will,
          n: delveEntryQuestion.recommended,
        })
      }}
    </p>
    <div class="delve-entry__buttons">
      <button
        class="delve-entry__btn is-enter"
        type="button"
        data-testid="delve-entry-confirm"
        @click="answerDelveEntry(true)"
      >
        {{ t('delve.confirm.enter') }}
      </button>
      <button
        class="delve-entry__btn"
        type="button"
        data-testid="delve-entry-cancel"
        @click="answerDelveEntry(false)"
      >
        {{ t('delve.confirm.cancel') }}
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { answerDelveEntry, delveEntryQuestion } from '@/composables/use-delve-entry';
import { useHeroStore } from '@/stores/hero-store';
import { useHeroToolStore } from '@/stores/hero-tool-store';
import { useWorldMapStore } from '@/stores/world-map-store';

const { t } = useI18n();
const heroStore = useHeroStore();
const heroToolStore = useHeroToolStore();
const worldMapStore = useWorldMapStore();

const cancel = () => answerDelveEntry(false);

watch(
  [
    () => heroStore.heroCoordinates?.columnIndex,
    () => heroStore.heroCoordinates?.rowIndex,
    () => worldMapStore.currentMapId,
    () => heroToolStore.isDragging,
  ],
  cancel,
);

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && delveEntryQuestion.value) cancel();
}

onMounted(() => window.addEventListener('keydown', onKeydown));
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown);
  cancel();
});
</script>

<style scoped>
.delve-entry {
  position: absolute;
  left: 50%;
  bottom: 24px;
  z-index: 130;
  display: grid;
  gap: 10px;
  width: min(320px, calc(100% - 32px));
  padding: 14px 16px;
  transform: translateX(-50%);
  border: 1px solid #4a5862;
  border-radius: 10px;
  background: #14120e;
}
.delve-entry__text {
  margin: 0;
  color: #ede3d2;
  font-family: 'Alegreya Sans', sans-serif;
  font-size: 0.95rem;
  text-align: center;
}
.delve-entry__buttons {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}
.delve-entry__btn {
  text-transform: uppercase;
  min-height: 40px;
  padding: 8px 10px;
  border-radius: 10px;
  border: 1px solid #4a5862;
  background: #1e2427;
  color: #ede3d2;
  font-family: Cinzel, serif;
  font-size: 0.8rem;
  font-weight: 700;
  letter-spacing: 0.05em;
}
.delve-entry__btn.is-enter {
  border-color: #a0285a;
  background: linear-gradient(180deg, #7e1a40, #5a0f2c);
}
</style>
