import { computed, ref } from 'vue';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import { coordinateKey } from '@hexoflat/engine/utils/hex-utils';
import { i18n } from '@/i18n';
import { crossAfterConfirmedStep } from '@/composables/use-board-crossing';
import { effortChallenge } from '@/services/effort/effort-projection';
import {
  announceConfirmedStep,
  isStepConflict,
  showStepRefusal,
} from '@/services/hero-movement/land-step';
import { useHeroStore } from '@/stores/hero-store';
import { useHeroToolStore } from '@/stores/hero-tool-store';
import { useWorldMapStore } from '@/stores/world-map-store';

const asked = ref(false);

export const effortBusy = ref(false);
export const effortQuestion = computed(() => (asked.value ? effortChallenge.value : null));

export function closeEffortStep(): void {
  asked.value = false;
}

function refuse(code: string | undefined): void {
  if (isStepConflict(code)) return;
  closeEffortStep();
  showStepRefusal(code);
}

export async function askEffortStep(target: IHexCoordinates): Promise<void> {
  if (effortBusy.value) return;
  const challenge = effortChallenge.value;
  if (challenge && coordinateKey(challenge.target) === coordinateKey(target)) {
    asked.value = true;
    return;
  }
  effortBusy.value = true;
  try {
    const { columnIndex, rowIndex } = target;
    const outcome = await useWorldMapStore().walkOnServer({
      type: 'REQUEST_EFFORT_STEP',
      payload: { target: { columnIndex, rowIndex } },
    });
    if (outcome.ok) asked.value = true;
    else refuse(outcome.code);
  } finally {
    effortBusy.value = false;
  }
}

export async function answerEffortStep(answer: number): Promise<void> {
  const challenge = effortChallenge.value;
  const hero = useHeroStore();
  if (!challenge || hero.isHeroMoving || effortBusy.value) return;
  const world = useWorldMapStore();
  const boardId = world.snapshot?.boardId;
  if (!boardId) return;
  effortBusy.value = true;
  hero.isHeroMoving = true;
  try {
    const outcome = await world.walkOnServer({
      type: 'ANSWER_EFFORT_STEP',
      payload: { challengeId: challenge.challengeId, answer },
    });
    if (!outcome.ok) {
      refuse(outcome.code);
      return;
    }
    if (!outcome.moved) {
      useHeroToolStore().setActionMessage(i18n.global.t('effort.wrong'));
      return;
    }
    closeEffortStep();
    announceConfirmedStep(hero, outcome.ambush);
    await crossAfterConfirmedStep(boardId);
  } finally {
    hero.isHeroMoving = false;
    effortBusy.value = false;
  }
}
