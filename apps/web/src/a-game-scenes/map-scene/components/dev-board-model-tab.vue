<template>
  <section class="model-tab" data-testid="dev-model-tab">
    <p v-if="!model.activeRecipe.value" role="status">{{ t('devBoard.preview.noRecipe') }}</p>
    <template v-else>
      <div class="model-tab__facts">
        <span>{{ model.activeRecipe.value.id }} · v{{ model.activeRecipe.value.version }}</span>
        <span
          >{{ t('devBoard.preview.seed') }}
          <code data-testid="dev-preview-seed">{{ model.seed.value }}</code></span
        >
      </div>
      <p v-if="model.previewError.value" class="model-tab__error" data-testid="dev-model-error">
        {{ model.previewError.value }}
      </p>
      <DevBoardPreviewGrid
        v-if="model.board.value"
        :cells="model.board.value.cells"
        :is-walkable-floor="isWalkableFloor"
        :width="model.board.value.map.width"
        :highlights="model.highlightedCells.value"
        :selected="model.inspectedCoordinates.value"
        @select="model.inspectedCoordinates.value = $event"
      />

      <table v-if="model.rules.value.length" class="model-tab__rules">
        <thead>
          <tr>
            <th>{{ t('devBoard.preview.rule') }}</th>
            <th>{{ t('devBoard.preview.wanted') }}</th>
            <th>{{ t('devBoard.preview.placed') }}</th>
            <th>{{ t('devBoard.preview.adjust') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="rule in model.rules.value"
            :key="rule.ruleId"
            :class="{ 'model-tab__rule--short': rule.outcome === 'short' }"
            :title="rule.note"
            :data-testid="`dev-model-rule-${rule.ruleId}`"
            @mouseenter="model.hoveredRuleId.value = rule.ruleId"
            @mouseleave="model.hoveredRuleId.value = null"
          >
            <td>{{ rule.ruleId }}</td>
            <td>{{ rule.wanted }}</td>
            <td>{{ rule.placed }}</td>
            <td class="model-tab__buttons">
              <button
                type="button"
                :aria-label="t('devBoard.preview.decrease', { rule: rule.ruleId })"
                :data-testid="`dev-model-minus-${rule.ruleId}`"
                @click="model.adjust(rule.ruleId, -1)"
              >
                −
              </button>
              <button
                type="button"
                :aria-label="t('devBoard.preview.increase', { rule: rule.ruleId })"
                :data-testid="`dev-model-plus-${rule.ruleId}`"
                @click="model.adjust(rule.ruleId, 1)"
              >
                +
              </button>
            </td>
          </tr>
        </tbody>
      </table>

      <ul v-if="notedRules.length" class="model-tab__notes">
        <li v-for="rule in notedRules" :key="rule.ruleId">{{ rule.ruleId }}: {{ rule.note }}</li>
      </ul>

      <div
        v-if="model.inspectedCoordinates.value"
        class="model-tab__trace"
        data-testid="dev-model-trace"
      >
        <div>
          {{ model.inspectedCoordinates.value.columnIndex }}:{{
            model.inspectedCoordinates.value.rowIndex
          }}
        </div>
        <div v-if="!model.inspectedEntries.value.length">{{ t('devBoard.preview.noTrace') }}</div>
        <div v-for="(entry, index) in model.inspectedEntries.value" :key="index">
          {{ entry.stage }} / {{ entry.pieceId }}
          <template v-if="entry.ruleId"> / {{ entry.ruleId }}</template>
          <template v-if="entry.note"> — {{ entry.note }}</template>
        </div>
      </div>

      <div class="model-tab__params">
        <label>
          tier
          <select v-model.number="model.params.value.tier" data-testid="dev-model-tier">
            <option v-for="value in PARAM_VALUES" :key="value" :value="value">{{ value }}</option>
          </select>
        </label>
        <label>
          partySize
          <select v-model.number="model.params.value.partySize" data-testid="dev-model-party-size">
            <option v-for="value in PARAM_VALUES" :key="value" :value="value">{{ value }}</option>
          </select>
        </label>
      </div>

      <div class="model-tab__actions">
        <button type="button" data-testid="dev-model-other-seed" @click="model.nextSeed()">
          {{ t('devBoard.preview.nextSeed') }}
        </button>
        <button
          type="button"
          :disabled="!model.isDirty.value"
          data-testid="dev-model-reset"
          @click="model.reset()"
        >
          {{ t('devBoard.preview.reset') }}
        </button>
        <button
          type="button"
          :disabled="!model.isDirty.value || model.isSaving.value"
          data-testid="dev-model-save"
          @click="save"
        >
          {{ t('devBoard.preview.save') }}
        </button>
      </div>
    </template>
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useBoardModelDraft } from '@/composables/use-board-model-draft';
import { useHeroToolStore } from '@/stores/hero-tool-store';
import { useDevBoardLocale } from '@/services/dev/dev-board-locale';
import type { IsWalkableFloor } from './dev-board-bridge';
import DevBoardPreviewGrid from './dev-board-preview-grid.vue';

const props = defineProps<{ recipeId: string; isWalkableFloor: IsWalkableFloor }>();
const PARAM_VALUES = [1, 2, 3, 4];

const model = useBoardModelDraft(props.recipeId);
const { t } = useDevBoardLocale();
const notedRules = computed(() => model.rules.value.filter((rule) => rule.outcome !== 'placed'));

async function save() {
  const result = await model.save();
  const message = result.ok ? t('devBoard.preview.saved') : t('devBoard.preview.saveFailed');
  useHeroToolStore().setActionMessage(
    'reason' in result && result.reason ? result.reason : message,
    null,
    null,
    result.ok ? 'success' : 'warn',
  );
}
</script>

<style scoped>
.model-tab {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.model-tab__facts {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 12px;
}

.model-tab__rules {
  border-collapse: collapse;
  width: 100%;
}

.model-tab__rules th,
.model-tab__rules td {
  text-align: left;
  padding: 1px 4px;
}

.model-tab__rules tbody tr:hover {
  background: rgb(255 255 255 / 15%);
}

.model-tab__rule--short td {
  color: #ffb4a2;
}

.model-tab__buttons {
  display: flex;
  gap: 2px;
}

.model-tab__notes {
  margin: 0;
  padding-left: 14px;
  opacity: 0.8;
}

.model-tab__params,
.model-tab__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.model-tab__trace {
  padding: 2px 4px;
  background: rgb(255 255 255 / 10%);
}

.model-tab__error {
  margin: 0;
  color: #ffb4a2;
}
</style>
