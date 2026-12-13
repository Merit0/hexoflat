import { ref } from 'vue';
import {
  giveUpQuest,
  pauseQuest,
  openQuestChest,
  pickUpQuestLoot,
  returnFromQuest,
  startSeekerQuest,
  stepQuest,
  stepQuestBack,
  type QuestRunOutcome,
} from '@/services/quests/quest-run-commands';
import { closeKnowledgePanel } from '@/composables/use-knowledge-panel';
import { questRefusalText } from '@/composables/quest-messages';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import { questRun } from '@/services/quests/quest-run-projection';
import { isViewingWorldLocation, routeToLocation } from '@/services/world/location-navigator';
import { cacheServedDocument, refetchServedWorld } from '@/services/world/served-world';
import { useWorldMapStore } from '@/stores/world-map-store';
import { useHeroToolStore } from '@/stores/hero-tool-store';
import type { FieldClick } from '@/services/quests/quest-field-model';
import { expectArrival, heldLocationKey } from '@/services/world/presence-location';

const message = ref<string | null>(null);

async function leaveQuestField() {
  await closeKnowledgePanel(false);
  const place = heldLocationKey();
  if (!place) return;
  const document = await refetchServedWorld();
  if (document) cacheServedDocument(document);
  useWorldMapStore().goToLocation(place);
  if (!isViewingWorldLocation(place)) await routeToLocation(place);
}
const busy = ref(false);

async function run(action: () => Promise<QuestRunOutcome>): Promise<boolean> {
  if (busy.value) return false;
  busy.value = true;
  message.value = null;
  const wasInQuest = questRun.value !== null;
  const endExit = wasInQuest ? expectArrival() : undefined;
  try {
    const outcome = await action();
    if (!outcome.ok) useHeroToolStore().setActionMessage(questRefusalText(outcome.reason));
    if (outcome.ok && wasInQuest && !questRun.value) await leaveQuestField();
    return outcome.ok;
  } finally {
    endExit?.();
    busy.value = false;
  }
}

export function useQuestRunActions() {
  return {
    message,
    busy,
    start: async (questId: string) => {
      const started = await run(() => startSeekerQuest(questId));
      if (started) await closeKnowledgePanel(false);
      return started;
    },
    giveUp: () => run(giveUpQuest),
    returnToCamp: () => run(returnFromQuest),
    pause: () => run(pauseQuest),
    openChest: () => run(openQuestChest),
    pickUp: (hex: IHexCoordinates) => run(() => pickUpQuestLoot(hex)),
    click: (action: FieldClick) => {
      if (!action) return Promise.resolve(false);
      if (action.kind === 'back') return run(stepQuestBack);
      return run(() => stepQuest(action.hex satisfies IHexCoordinates));
    },
  };
}
