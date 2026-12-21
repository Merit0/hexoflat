<template>
  <aside
    class="dev-board-panel"
    :class="{
      'dev-board-panel--collapsed': panelStore.isCollapsed,
      'dev-board-panel--expanded': !panelStore.isCollapsed && tab !== 'board',
    }"
    data-testid="dev-board-panel"
  >
    <button
      type="button"
      class="dev-board-panel__header"
      data-testid="dev-board-panel-collapse-toggle"
      :aria-expanded="!panelStore.isCollapsed"
      @click="panelStore.toggleCollapsed()"
    >
      <span class="dev-board-panel__chevron">{{ panelStore.isCollapsed ? '▸' : '▾' }}</span>
      {{ t('devBoard.title') }}
    </button>

    <div
      v-if="!panelStore.isCollapsed && DevDelvesTab"
      class="dev-board-panel__tabs"
      role="group"
      :aria-label="t('devBoard.tabs')"
    >
      <button
        type="button"
        data-testid="dev-board-tab"
        :aria-pressed="tab === 'board'"
        @click="tab = 'board'"
      >
        {{ t('devBoard.board') }}
      </button>
      <button
        v-if="previewRecipeId"
        type="button"
        data-testid="dev-board-preview-tab"
        :aria-pressed="tab === 'preview'"
        @click="tab = 'preview'"
      >
        {{ t('devBoard.preview.tab') }}
      </button>
      <button
        v-if="snapshot?.boardId"
        type="button"
        data-testid="dev-board-diagnostics-tab"
        :aria-pressed="tab === 'diagnostics'"
        @click="tab = 'diagnostics'"
      >
        {{ t('devBoard.diagnostics.tab') }}
      </button>
      <button
        type="button"
        data-testid="dev-board-delves-tab"
        :aria-pressed="tab === 'delves'"
        @click="tab = 'delves'"
      >
        {{ t('devBoard.delves.tab') }}
      </button>
    </div>

    <template v-if="!panelStore.isCollapsed && tab === 'board'">
      <dl class="dev-board-panel__facts">
        <dt>{{ t('devBoard.location') }}</dt>
        <dd>{{ worldStore.currentLocationKey }}</dd>
        <dt>{{ t('devBoard.kind') }}</dt>
        <dd>{{ descriptor?.kind ?? '—' }}</dd>
        <template v-if="descriptor?.kind === 'STATIC'">
          <dt>{{ t('devBoard.drawingHash') }}</dt>
          <dd>{{ descriptor.drawingHash?.slice(0, 8) ?? '—' }}</dd>
        </template>
        <template v-if="descriptor?.kind === 'RECIPE'">
          <dt>{{ t('devBoard.recipe') }}</dt>
          <dd>{{ descriptor.recipeId }} v{{ descriptor.version }}</dd>
        </template>
      </dl>

      <section
        v-if="measurements"
        class="dev-board-panel__measurements"
        data-testid="dev-measurements"
      >
        <header class="dev-board-panel__header">{{ t('devBoard.measures.title') }}</header>
        <dl class="dev-board-panel__facts">
          <dt>{{ t('devBoard.measures.tiles') }}</dt>
          <dd>{{ measurements.totalTiles }}</dd>
          <dt>{{ t('devBoard.measures.passableTerrain') }}</dt>
          <dd>{{ measurements.passableTerrain }}</dd>
          <dt>{{ t('devBoard.measures.reachable') }}</dt>
          <dd>{{ measurements.reachable }}</dd>
          <dt>{{ t('devBoard.measures.farthest') }}</dt>
          <dd>{{ measurements.farthestSteps }}</dd>
        </dl>
      </section>

      <label v-if="canEditBoard" class="dev-board-panel__toggle">
        <input
          type="checkbox"
          data-testid="dev-edit-board-toggle"
          :checked="editorStore.isEditing"
          @change="onToggleEditBoard"
        />
        {{ t('devBoard.edit') }}
      </label>

      <label class="dev-board-panel__toggle">
        <input
          type="checkbox"
          data-testid="dev-show-whole-board-toggle"
          :checked="panelStore.showWholeBoard"
          @change="panelStore.toggleShowWholeBoard()"
        />
        {{ t('devBoard.showWhole') }}
      </label>
    </template>
    <DevBoardModelTab
      v-else-if="!panelStore.isCollapsed && tab === 'preview' && previewRecipeId"
      :key="`${snapshot?.boardId}:${previewRecipeId}`"
      :recipe-id="previewRecipeId"
      :is-walkable-floor="isWalkableFloor"
    />
    <DevBoardDiagnosticsTab
      v-else-if="!panelStore.isCollapsed && tab === 'diagnostics' && snapshot?.boardId"
      :map-id="snapshot.boardId"
    />
    <component
      :is="DevDelvesTab"
      v-else-if="!panelStore.isCollapsed && tab === 'delves' && DevDelvesTab"
    />
  </aside>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent, ref, watch } from 'vue';
import { isTerrainPassable } from '@hexoflat/engine/boards/terrain';
import DevBoardModelTab from '@/a-game-scenes/map-scene/components/dev-board-model-tab.vue';
import { useWorldMapStore } from '@/stores/world-map-store';
import { useDevBoardPanelStore } from '@/stores/dev-board-panel-store';
import { useStaticBoardEditorStore } from '@/stores/static-board-editor-store';
import { useDevBoardLocale } from '@/services/dev/dev-board-locale';
import type { IsWalkableFloor } from './dev-board-bridge';
import DevBoardDiagnosticsTab from './dev-board-diagnostics-tab.vue';

defineProps<{ isWalkableFloor: IsWalkableFloor }>();

const DevDelvesTab = import.meta.env.DEV
  ? defineAsyncComponent(() => import('./dev-delves-tab.vue'))
  : null;
const { t } = useDevBoardLocale();
const tab = ref<'board' | 'preview' | 'diagnostics' | 'delves'>('board');
const worldStore = useWorldMapStore();
const panelStore = useDevBoardPanelStore();
const editorStore = useStaticBoardEditorStore();

const snapshot = computed(() => {
  const held = worldStore.snapshot;
  return held && held.boardId === worldStore.currentMapId ? held : null;
});
const descriptor = computed(() => snapshot.value?.descriptor);
const previewRecipeId = computed(() =>
  descriptor.value?.kind === 'RECIPE' ? descriptor.value.recipeId : null,
);
watch([previewRecipeId, () => snapshot.value?.boardId], ([recipeId, mapId]) => {
  if ((tab.value === 'preview' && !recipeId) || (tab.value === 'diagnostics' && !mapId)) {
    tab.value = 'board';
  }
});
const measurements = computed(() => {
  if (!snapshot.value) return null;
  const { cells, reach } = snapshot.value;
  return {
    totalTiles: cells.length,
    passableTerrain: cells.filter(
      (cell) => cell.kind === 'revealed' && isTerrainPassable(cell.cellType),
    ).length,
    reachable: reach.size,
    farthestSteps: Math.max(0, ...Array.from(reach.values(), ({ steps }) => steps)),
  };
});
const canEditBoard = computed(
  () => descriptor.value?.kind === 'STATIC' && descriptor.value.drawingHash !== undefined,
);

function onToggleEditBoard() {
  if (editorStore.isEditing) {
    editorStore.cancelEditing();
  } else {
    editorStore.startEditing(worldStore.currentLocationKey);
  }
}
</script>

<style scoped>
.dev-board-panel {
  position: absolute;
  top: 8px;
  left: 8px;
  z-index: 20;
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px 10px;
  background: rgb(0 0 0 / 70%);
  color: #fff;
  font-size: 11px;
  font-family: monospace;
  border-radius: 6px;
  max-width: 220px;
}

.dev-board-panel--collapsed {
  padding: 4px 8px;
}

.dev-board-panel--expanded {
  box-sizing: border-box;
  width: max-content;
  max-width: min(680px, calc(100% - 16px));
  max-height: calc(100% - 16px);
  overflow-y: auto;
}

.dev-board-panel__tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.dev-board-panel__tabs button {
  padding: 2px 5px;
  font: inherit;
}

.dev-board-panel__tabs button[aria-pressed='true'] {
  font-weight: bold;
}

.dev-board-panel__header {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  font-weight: bold;
  opacity: 0.8;
  cursor: pointer;
  text-align: left;
}

.dev-board-panel__chevron {
  width: 1em;
}

.dev-board-panel__facts {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 2px 8px;
  margin: 0;
}

.dev-board-panel__facts dt {
  opacity: 0.7;
}

.dev-board-panel__facts dd {
  margin: 0;
  word-break: break-all;
}

.dev-board-panel__measurements {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.dev-board-panel__toggle {
  display: flex;
  align-items: center;
  gap: 4px;
  cursor: pointer;
}
</style>
