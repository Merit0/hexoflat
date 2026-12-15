import { computed, ref } from 'vue';
import { BOARD_MODELS } from '@hexoflat/engine/content/boards/models/index';
import type { BoardRecipeInput } from '@hexoflat/engine/content/boards/recipe-schema';
import { adjustRuleCount } from '@hexoflat/engine/boards/board-model-edit';
import { runBoardPipeline } from '@hexoflat/engine/boards/pipeline/run-board-pipeline';
import { summarizeRules } from '@hexoflat/engine/boards/pipeline/trace';
import { delveLevelParamsOf } from '@hexoflat/engine/delves/delve-level-keys';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import { saveBoardModel } from '@/services/dev/board-model-save-client';
import { GameBoards } from '@hexoflat/engine/world/game-boards';

export function useBoardModelDraft(recipeId: string) {
  const draft = ref<BoardRecipeInput | null>(null);
  const seed = ref(crypto.randomUUID());
  const params = ref({ tier: 1, partySize: 1 });
  const hoveredRuleId = ref<string | null>(null);
  const inspectedCoordinates = ref<IHexCoordinates | null>(null);
  const isSaving = ref(false);
  const activeRecipe = computed(() => draft.value ?? BOARD_MODELS[recipeId] ?? null);

  const preview = computed(() => {
    if (!activeRecipe.value) return null;
    try {
      return runBoardPipeline(activeRecipe.value, {
        boardId: activeRecipe.value.id,
        seed: seed.value,
        params: { ...delveLevelParamsOf(activeRecipe.value.id), ...params.value },
        game: new GameBoards(),
      });
    } catch (error) {
      return { error: error instanceof Error ? error.message : String(error) };
    }
  });

  const previewError = computed(() =>
    preview.value && 'error' in preview.value ? preview.value.error : null,
  );
  const board = computed(() => (preview.value && 'map' in preview.value ? preview.value : null));
  const rules = computed(() => (board.value ? summarizeRules(board.value.trace) : []));
  const isDirty = computed(() => draft.value !== null);
  const inspectedEntries = computed(() => {
    const at = inspectedCoordinates.value;
    return at ? (board.value?.trace.entriesAt(at) ?? []) : [];
  });
  const highlightedCells = computed(
    () => new Set(hoveredRuleId.value ? board.value?.trace.ruleCellKeys(hoveredRuleId.value) : []),
  );

  function adjust(ruleId: string, delta: number): void {
    if (!activeRecipe.value) return;
    draft.value = adjustRuleCount(activeRecipe.value, ruleId, delta);
  }

  function reset(): void {
    draft.value = null;
  }

  function nextSeed(): void {
    seed.value = crypto.randomUUID();
    inspectedCoordinates.value = null;
  }

  async function save() {
    if (!activeRecipe.value) return { ok: false };
    isSaving.value = true;
    try {
      return await saveBoardModel(activeRecipe.value);
    } catch {
      return { ok: false };
    } finally {
      isSaving.value = false;
    }
  }

  return {
    activeRecipe,
    seed,
    params,
    board,
    rules,
    previewError,
    isDirty,
    inspectedEntries,
    inspectedCoordinates,
    highlightedCells,
    hoveredRuleId,
    isSaving,
    adjust,
    reset,
    nextSeed,
    save,
  };
}
