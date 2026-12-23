import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { questRefusalText } from '@/composables/quest-messages';
import { refreshQuestBoard, syncQuestBoard } from '@/services/quests/quest-commands';
import { isRecoveredRefusal } from '@/services/world/held-map';
import { useBannerMessageStore } from '@/stores/banner-message-store';
import { useQuestStore } from '@/stores/quest-store';

export function useQuestBoardSession() {
  const { t } = useI18n();
  const store = useQuestStore();
  const bannerMessage = useBannerMessageStore();
  const syncing = ref(false);
  const refreshing = ref(false);
  const busy = computed(() => syncing.value || refreshing.value);
  const quote = computed(() => {
    if (!store.board) return null;
    const { dayId, refreshPrice } = store.board;
    return { dayId, refreshPrice };
  });
  const day = computed(() => quote.value?.dayId);
  let mounted = true;

  function report(reason: string) {
    if (mounted && reason !== 'CONTEXT_CHANGED' && !isRecoveredRefusal(reason)) {
      bannerMessage.showMessage(questRefusalText(reason));
    }
  }

  async function sync() {
    if (syncing.value) return;
    syncing.value = true;
    try {
      const result = await syncQuestBoard();
      if (!result.ok) report(result.reason);
    } finally {
      syncing.value = false;
    }
  }

  async function refresh() {
    const current = quote.value;
    if (busy.value || !current) return;
    refreshing.value = true;
    try {
      const result = await refreshQuestBoard(current);
      if (!mounted) return;
      if (!result.ok) {
        report(result.reason);
        if (['QUEST_BOARD_STALE', 'REVISION_CONFLICT'].includes(result.reason)) {
          await sync();
        }
        return;
      }
      bannerMessage.showMessage(
        t('quest.board.refresh.done'),
        'will',
        current.refreshPrice,
        'success',
      );
    } finally {
      refreshing.value = false;
    }
  }

  void sync();
  watch(day, (dayId, previousDay) => {
    if (dayId !== undefined && previousDay !== undefined) void sync();
  });
  onBeforeUnmount(() => {
    mounted = false;
  });

  return { quote, busy, refresh };
}
