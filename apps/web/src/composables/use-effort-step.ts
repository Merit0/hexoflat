import { computed, ref } from 'vue';
import type HexMapModel from '@hexoflat/engine/map/models/hex-map-model';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import { isEnterableTile } from '@hexoflat/engine/hero-movement/move-planner';
import { travelStepBudget } from '@hexoflat/engine/knowledge/math';
import { coordinateKey, hexDistance } from '@hexoflat/engine/utils/hex-utils';
import { i18n } from '@/i18n';
import { crossExitIfStanding } from '@/composables/use-board-crossing';
import { portalFxBusy } from '@/render/portal-fx';
import { effortChallenge } from '@/services/effort/effort-projection';
import { isBlockedStep, landStep, logWalk } from '@/services/hero-movement/land-step';
import { inventorySession } from '@/services/inventory/inventory-session';
import { isRecoveredRefusal } from '@/services/world/held-map';
import { useHeroStore } from '@/stores/hero-store';
import { useHeroToolStore } from '@/stores/hero-tool-store';
import { useWorldMapStore } from '@/stores/world-map-store';

const { t } = i18n.global;
const asked = ref(false);
const CONFLICT_CODES = ['conflict', 'REVISION_CONFLICT'];

export const effortBusy = ref(false);
export const effortQuestion = computed(() => (asked.value ? effortChallenge.value : null));

export function closeEffortStep(): void {
  asked.value = false;
}

function warn(text: string): void {
  useHeroToolStore().setActionMessage(text);
}

function refuse(code: string | undefined): void {
  if (CONFLICT_CODES.includes(code ?? '')) return;
  closeEffortStep();
  if (isRecoveredRefusal(code) || inventorySession.status !== 'live') return;
  if (isBlockedStep(code)) warn(t('moveBlocked.blockedTile'));
  else if (code === 'BATTLE_OPEN') warn(t('moveBlocked.inBattle'));
  else warn(t('effort.gone'));
}

export function needsEffortStep(target: IHexCoordinates): boolean {
  const hero = useHeroStore();
  const map = useWorldMapStore().map as HexMapModel | null;
  if (!map || !hero.heroCoordinates || hero.isHeroMoving || portalFxBusy.value) return false;
  if (hero.knowledge?.current !== 0) return false;
  if (hexDistance(hero.heroCoordinates, target) !== 1 || !isEnterableTile(map, target))
    return false;
  return travelStepBudget(1, 0, hero.willZoneContext, hero.worldStepContext) === 0;
}

export async function askEffortStep(target: IHexCoordinates): Promise<void> {
  if (effortBusy.value) return;
  const open = effortChallenge.value;
  if (open && coordinateKey(open.target) === coordinateKey(target)) {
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

async function sendAnswer(answer: number): Promise<boolean> {
  const challenge = effortChallenge.value;
  const hero = useHeroStore();
  const world = useWorldMapStore();
  if (!challenge || hero.isHeroMoving) return false;
  hero.isHeroMoving = true;
  try {
    const outcome = await world.walkOnServer({
      type: 'ANSWER_EFFORT_STEP',
      payload: { challengeId: challenge.challengeId, answer },
    });
    if (!outcome.ok) refuse(outcome.code);
    else if (!outcome.moved) warn(t('effort.wrong'));
    if (!outcome.moved) return false;
    closeEffortStep();
    landStep(hero, world, challenge.target, outcome.ambush);
    logWalk(hero, 1);
    return true;
  } finally {
    hero.isHeroMoving = false;
  }
}

export async function answerEffortStep(answer: number): Promise<void> {
  if (effortBusy.value) return;
  effortBusy.value = true;
  try {
    if (await sendAnswer(answer)) await crossExitIfStanding();
  } finally {
    effortBusy.value = false;
  }
}
