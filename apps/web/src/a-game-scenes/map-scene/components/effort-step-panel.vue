<template>
  <form
    v-if="effortQuestion"
    class="effort-step"
    role="dialog"
    :aria-label="t('effort.title')"
    data-testid="effort-step"
    :data-challenge="effortQuestion.challengeId"
    @submit.prevent="submit"
  >
    <p class="effort-step__title">{{ t('effort.title') }}</p>
    <p class="effort-step__question" data-testid="effort-step-question">
      {{ mathExpression(effortQuestion.question) }} = ?
    </p>
    <input
      ref="field"
      v-model="typed"
      class="effort-step__answer"
      type="text"
      inputmode="numeric"
      autocomplete="off"
      maxlength="6"
      :aria-label="t('effort.answer')"
      data-testid="effort-step-answer"
    />
    <div class="effort-step__buttons">
      <button
        class="effort-step__btn is-submit"
        type="submit"
        :disabled="answer === null || effortBusy"
        data-testid="effort-step-submit"
      >
        {{ t('effort.submit') }}
      </button>
      <button
        class="effort-step__btn"
        type="button"
        data-testid="effort-step-cancel"
        @click="closeEffortStep"
      >
        {{ t('effort.cancel') }}
      </button>
    </div>
  </form>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import {
  answerEffortStep,
  closeEffortStep,
  effortBusy,
  effortQuestion,
} from '@/composables/use-effort-step';
import { mathExpression } from '@/services/knowledge/math-expression';
import { useBattleStore } from '@/stores/battle-store';
import { useHeroStore } from '@/stores/hero-store';
import { useHeroToolStore } from '@/stores/hero-tool-store';
import { useWorldMapStore } from '@/stores/world-map-store';

const { t } = useI18n();
const heroStore = useHeroStore();
const heroToolStore = useHeroToolStore();
const worldMapStore = useWorldMapStore();
const battleStore = useBattleStore();

const field = ref<HTMLInputElement | null>(null);
const typed = ref('');
const answer = computed(() => (/^\d+$/.test(typed.value.trim()) ? Number(typed.value) : null));

function submit() {
  if (answer.value !== null) void answerEffortStep(answer.value);
}

watch(
  () => effortQuestion.value?.challengeId,
  async (challengeId) => {
    typed.value = '';
    if (!challengeId) return;
    await nextTick();
    field.value?.focus();
  },
  { immediate: true },
);

watch(
  [
    () => heroStore.heroCoordinates?.columnIndex,
    () => heroStore.heroCoordinates?.rowIndex,
    () => worldMapStore.currentMapId,
    () => heroToolStore.isDragging,
    () => battleStore.inBattle,
  ],
  closeEffortStep,
);

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') closeEffortStep();
}

onMounted(() => window.addEventListener('keydown', onKeydown));
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown);
  closeEffortStep();
});
</script>

<style scoped>
.effort-step {
  position: absolute;
  left: 50%;
  bottom: 96px;
  z-index: 130;
  display: grid;
  gap: 10px;
  width: min(260px, calc(100% - 32px));
  padding: 14px 16px;
  transform: translateX(-50%);
  border: 1px solid #4a5862;
  border-radius: 10px;
  background: #14120e;
}
.effort-step__title,
.effort-step__question {
  margin: 0;
  color: #ede3d2;
  font-family: 'Alegreya Sans', sans-serif;
  font-size: 0.95rem;
  text-align: center;
}
.effort-step__question {
  font-size: 1.4rem;
  font-weight: 700;
}
.effort-step__answer {
  min-height: 40px;
  padding: 6px 10px;
  border: 1px solid #4a5862;
  border-radius: 10px;
  background: #1e2427;
  color: #ede3d2;
  font-family: 'Alegreya Sans', sans-serif;
  font-size: 1.1rem;
  text-align: center;
}
.effort-step__buttons {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}
.effort-step__btn {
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
.effort-step__btn.is-submit {
  border-color: #a0285a;
  background: linear-gradient(180deg, #7e1a40, #5a0f2c);
}
.effort-step__btn:disabled {
  opacity: 0.5;
}
</style>
