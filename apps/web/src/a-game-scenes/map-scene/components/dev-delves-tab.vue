<template>
  <section class="dev-delves" data-testid="dev-delves-tab" :aria-busy="state.status === 'running'">
    <div class="dev-delves__filters">
      <label>
        {{ t('devBoard.delves.profile') }}
        <select v-model="profileId" data-testid="dev-delves-profile">
          <option v-for="{ id, tier } in DELVE_PROFILES" :key="id" :value="id">
            {{ t('devBoard.delves.profileOption', { id, tier }) }}
          </option>
        </select>
      </label>
      <label>
        {{ t('devBoard.delves.seeds') }}
        <select v-model.number="seeds" data-testid="dev-delves-seeds">
          <option v-for="count in DELVE_SEED_COUNTS" :key="count" :value="count">
            {{ count }}
          </option>
        </select>
      </label>
    </div>

    <p v-if="state.status === 'running'" role="status" class="dev-delves__status">
      {{ t('devBoard.delves.running') }}
    </p>
    <div v-else-if="state.status === 'failed'" class="dev-delves__status">
      <p role="alert">{{ t('devBoard.delves.failed') }}</p>
      <button type="button" data-testid="dev-delves-retry" @click="run">
        {{ t('devBoard.delves.retry') }}
      </button>
    </div>
    <template v-else-if="report">
      <p class="dev-delves__legend">{{ t('devBoard.delves.distribution') }}</p>
      <div class="dev-delves__scroll">
        <table data-testid="dev-delves-level-results">
          <caption>
            {{
              t('devBoard.delves.levelStats')
            }}
          </caption>
          <thead>
            <tr>
              <th scope="col">{{ t('devBoard.delves.level') }}</th>
              <th scope="col">{{ t('devBoard.delves.boards') }}</th>
              <th v-for="{ key, label } in distributions" :key="key" scope="col">
                {{ label }}
              </th>
              <th scope="col">{{ t('devBoard.delves.fallbacks') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="level in report.levels" :key="level.kind">
              <th scope="row">{{ levelNames[level.kind] }}</th>
              <td>{{ level.boards }}</td>
              <td v-for="{ key } in distributions" :key="key">{{ stats(level[key]) }}</td>
              <td>{{ level.fallbacks }}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <table class="dev-delves__totals" data-testid="dev-delves-summary">
        <caption>
          {{
            t('devBoard.delves.summary')
          }}
        </caption>
        <tbody>
          <tr v-for="{ label, value } in totals" :key="label">
            <th scope="row">{{ label }}</th>
            <td>{{ value }}</td>
          </tr>
        </tbody>
      </table>
    </template>
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { DELVE_PROFILES } from '@hexoflat/engine/content/delves/index';
import type { Distribution } from '@hexoflat/engine/delves/simulate-delves';
import { useDevDelveSimulation } from '@/composables/use-dev-delve-simulation';
import { DELVE_SEED_COUNTS } from '@/services/dev/delve-simulation.types';
import { useDevBoardLocale } from '@/services/dev/dev-board-locale';

const { t, locale } = useDevBoardLocale();
const { profileId, seeds, state, run } = useDevDelveSimulation();
const report = computed(() => (state.value.status === 'done' ? state.value.report : null));
const distributions = computed(
  () =>
    [
      { key: 'squads', label: t('devBoard.delves.squads') },
      { key: 'steps', label: t('devBoard.delves.steps') },
      { key: 'will', label: t('devBoard.delves.will') },
      { key: 'attempts', label: t('devBoard.delves.attempts') },
    ] as const,
);
const levelNames = computed(() => ({
  entry: t('devBoard.delves.levelKinds.entry'),
  cave: t('devBoard.delves.levelKinds.cave'),
  boss: t('devBoard.delves.levelKinds.boss'),
}));
const percent = computed(
  () => new Intl.NumberFormat(locale.value, { style: 'percent', maximumFractionDigits: 1 }),
);

function stats(value: Distribution | null): string {
  return value ? `${value.min} / ${value.median} / ${value.p90} / ${value.max}` : '—';
}

function share(count: number, total: number): string {
  return total ? `${percent.value.format(count / total)} (${count}/${total})` : '—';
}

const totals = computed(() => {
  if (!report.value) return [];
  const { levelCounts, treasure, totalWill, novice, current, proposal, seeds } = report.value;
  const levels = levelCounts.map((row) => t('devBoard.delves.levelCount', row)).join(', ');
  return [
    { label: t('devBoard.delves.levelCounts'), value: levels },
    { label: t('devBoard.delves.chests'), value: share(treasure.chests, treasure.caveLevels) },
    {
      label: t('devBoard.delves.guardedChests'),
      value: share(treasure.guardedChests, treasure.chests),
    },
    { label: t('devBoard.delves.keys'), value: share(treasure.keys, treasure.caveLevels) },
    {
      label: t('devBoard.delves.delvesWithGuards'),
      value: share(treasure.delvesWithGuardedChest, seeds),
    },
    { label: t('devBoard.delves.delvesWithKey'), value: share(treasure.delvesWithKey, seeds) },
    { label: t('devBoard.delves.totalWill'), value: stats(totalWill) },
    { label: t('devBoard.delves.noviceWill'), value: stats(novice.roundTripWill) },
    {
      label: t('devBoard.delves.novice', {
        budget: novice.budget,
        target: percent.value.format(novice.target),
      }),
      value: share(novice.completed, seeds),
    },
    { label: t('devBoard.delves.withinTarget'), value: share(current.withinTarget, seeds) },
    {
      label: t('devBoard.delves.capacity'),
      value: `${current.recommendedCapacity} → ${proposal.recommendedCapacity}`,
    },
    {
      label: t('devBoard.delves.willTarget'),
      value: `${current.willTarget.join('–')} → ${proposal.willTarget.join('–')}`,
    },
  ];
});
</script>

<style scoped>
.dev-delves {
  display: grid;
  gap: 8px;
  min-width: 0;
}

.dev-delves__filters {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 12px;
}

.dev-delves__filters label {
  display: grid;
  gap: 3px;
  max-width: 100%;
}

.dev-delves__filters select {
  max-width: 100%;
  font: inherit;
}

.dev-delves__legend,
.dev-delves__status,
.dev-delves__status p {
  margin: 0;
}

.dev-delves__legend {
  opacity: 0.7;
}

.dev-delves__status button {
  padding: 2px 5px;
  margin-top: 4px;
  font: inherit;
}

.dev-delves__scroll {
  overflow-x: auto;
}

.dev-delves table {
  width: 100%;
  border-collapse: collapse;
  font-variant-numeric: tabular-nums;
}

.dev-delves caption {
  font-weight: bold;
  text-align: left;
  padding-bottom: 3px;
}

.dev-delves th,
.dev-delves td {
  text-align: right;
  padding: 3px 5px;
  border-bottom: 1px solid rgb(255 255 255 / 16%);
}

.dev-delves th:first-child {
  text-align: left;
}

.dev-delves td {
  white-space: nowrap;
}

.dev-delves__totals td {
  white-space: normal;
}
</style>
