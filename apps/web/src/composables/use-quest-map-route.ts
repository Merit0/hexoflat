import { watch } from 'vue';
import { appRouter } from '@/router/app-router';
import { ROUTES } from '@/router/routes';
import { questRun, questRunKnown } from '@/services/quests/quest-run-projection';
import { arrivalTarget } from '@/services/world/presence-location';
import { closeKnowledgePanel } from './use-knowledge-panel';
import type { LocationKey } from '@hexoflat/engine/registry/location-key';

export function useQuestMapRoute(fallbackLocation: () => LocationKey) {
  watch(
    [
      () => questRun.value !== null,
      () => questRunKnown.value,
      () => appRouter().currentRoute.value.name,
    ],
    ([active, known, name]) => {
      if (active) {
        void closeKnowledgePanel(false);
        if (name !== ROUTES.QUEST_MAP) void appRouter().replace({ name: ROUTES.QUEST_MAP });
      } else if (known && name === ROUTES.QUEST_MAP) {
        void appRouter().replace({
          name: ROUTES.WORLD,
          params: { locationKey: arrivalTarget() ?? fallbackLocation() },
        });
      }
    },
    { immediate: true },
  );
}
