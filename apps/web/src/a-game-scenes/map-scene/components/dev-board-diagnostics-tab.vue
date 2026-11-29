<template>
  <section
    class="board-diagnostics"
    data-testid="dev-board-diagnostics"
    :aria-busy="state.kind === 'loading'"
  >
    <p v-if="state.kind === 'loading'" role="status">{{ t('devBoard.diagnostics.loading') }}</p>
    <p
      v-else-if="state.kind === 'unavailable'"
      role="status"
      data-testid="dev-board-diagnostics-unavailable"
    >
      {{ t('devBoard.diagnostics.unavailable') }}
    </p>
    <div v-else-if="state.kind === 'failed'">
      <p role="status">{{ t('devBoard.diagnostics.failed') }}</p>
      <button type="button" data-testid="dev-board-diagnostics-retry" @click="retry += 1">
        {{ t('devBoard.diagnostics.retry') }}
      </button>
    </div>
    <template v-else-if="state.kind === 'ready'">
      <dl>
        <dt>{{ t('devBoard.diagnostics.mapId') }}</dt>
        <dd>
          <code data-testid="dev-board-diagnostics-map-id">{{ mapId }}</code>
        </dd>
        <dt>{{ t('devBoard.diagnostics.hash') }}</dt>
        <dd>
          <code data-testid="dev-board-diagnostics-hash">{{ state.generation.hash }}</code>
        </dd>
        <dt>{{ t('devBoard.recipe') }}</dt>
        <dd>{{ state.generation.recipeId }} · v{{ state.generation.recipeVersion }}</dd>
        <dt>{{ t('devBoard.diagnostics.pipeline') }}</dt>
        <dd>v{{ state.generation.pipelineVersion }}</dd>
        <dt>{{ t('devBoard.diagnostics.cells') }}</dt>
        <dd>{{ state.generation.tracedCells }}</dd>
      </dl>
      <table data-testid="dev-board-diagnostics-attempts">
        <thead>
          <tr>
            <th scope="col">{{ t('devBoard.diagnostics.attempt') }}</th>
            <th scope="col">{{ t('devBoard.diagnostics.result') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="attempt in state.generation.attempts" :key="attempt.attempt">
            <th scope="row">
              {{ attempt.fallback ? t('devBoard.diagnostics.fallback') : attempt.attempt + 1 }}
            </th>
            <td>
              <template v-if="attempt.outcome === 'rejected'">
                {{ t(boardRejectionKey(attempt.code)) }}
                <code>({{ attempt.check }})</code>
              </template>
              <template v-else>{{ t('devBoard.diagnostics.accepted') }}</template>
            </td>
          </tr>
        </tbody>
      </table>
    </template>
  </section>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue';
import {
  readBoardDiagnostics,
  type BoardGenerationView,
} from '@/services/dev/board-diagnostics-client';
import { boardRejectionKey, useDevBoardLocale } from '@/services/dev/dev-board-locale';

type DiagnosticsState =
  | { kind: 'loading' | 'unavailable' | 'failed' }
  | { kind: 'ready'; generation: BoardGenerationView };

const props = defineProps<{ mapId: string }>();
const { t } = useDevBoardLocale();
const retry = ref(0);
const state = ref<DiagnosticsState>({ kind: 'loading' });

watch(
  () => [props.mapId, retry.value] as const,
  async ([mapId], _previous, onCleanup) => {
    let active = true;
    onCleanup(() => {
      active = false;
    });
    state.value = { kind: 'loading' };
    try {
      const reply = await readBoardDiagnostics(mapId);
      if (!active || props.mapId !== mapId) return;
      if (reply.mapId !== mapId) {
        state.value = { kind: 'failed' };
      } else if (reply.status === 'UNAVAILABLE') {
        state.value = { kind: 'unavailable' };
      } else {
        state.value = { kind: 'ready', generation: reply.generation };
      }
    } catch {
      if (active && props.mapId === mapId) state.value = { kind: 'failed' };
    }
  },
  { immediate: true },
);
</script>

<style scoped>
.board-diagnostics dl {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  gap: 3px 10px;
  margin: 0 0 8px;
}

.board-diagnostics dd {
  margin: 0;
  overflow-wrap: anywhere;
}

.board-diagnostics table {
  width: 100%;
  border-collapse: collapse;
  text-align: left;
}

.board-diagnostics th,
.board-diagnostics td {
  padding: 3px 6px;
  border-top: 1px solid rgb(255 255 255 / 20%);
}
</style>
