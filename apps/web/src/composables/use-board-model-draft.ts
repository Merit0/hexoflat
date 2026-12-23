import { computed, ref } from 'vue';
import { BOARD_MODELS } from '@hexoflat/engine/content/boards/models/index';
import { runBoardPipeline } from '@hexoflat/engine/board-setup/pipeline/run-board-pipeline';
import { delveLevelParamsOf } from '@hexoflat/engine/delves/delve-level-keys';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';

export function useBoardModelDraft(recipeId: string) {
  const activeRecipe = BOARD_MODELS[recipeId] ?? null;
  const seed = ref(crypto.randomUUID());
  const params = ref({ tier: 1, partySize: 1 });
  const inspectedCoordinates = ref<IHexCoordinates | null>(null);

  const preview = computed(() => {
    if (!activeRecipe) return null;
    try {
      return runBoardPipeline(activeRecipe, {
        boardId: activeRecipe.id,
        mapId: activeRecipe.id,
        seed: seed.value,
        params: { ...delveLevelParamsOf(activeRecipe.id), ...params.value },
      });
    } catch (error) {
      return { error: error instanceof Error ? error.message : String(error) };
    }
  });

  const previewError = computed(() =>
    preview.value && 'error' in preview.value ? preview.value.error : null,
  );
  const board = computed(() => (preview.value && 'map' in preview.value ? preview.value : null));
  const inspectedEntries = computed(() => {
    const at = inspectedCoordinates.value;
    return at ? (board.value?.trace.entriesAt(at) ?? []) : [];
  });

  function nextSeed(): void {
    seed.value = crypto.randomUUID();
    inspectedCoordinates.value = null;
  }

  return {
    activeRecipe,
    seed,
    params,
    board,
    previewError,
    inspectedEntries,
    inspectedCoordinates,
    nextSeed,
  };
}
