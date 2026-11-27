import { ensurePresence, sendQuestCommand } from '@/services/inventory/inventory-sync';
import { useWorldMapStore } from '@/stores/world-map-store';
import { HERO_ELSEWHERE } from '@hexoflat/engine/world/enter-rule';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import type { QuestRunAnswer } from './quest-run-transport';
import { captureQuestResult } from './quest-result';

type AppliedAnswer = Extract<QuestRunAnswer, { ok: true }>;
export type QuestRunOutcome =
  | {
      ok: true;
      arrival?: { world: NonNullable<AppliedAnswer['world']>; events: AppliedAnswer['events'] };
    }
  | { ok: false; reason: string };

function outcomeOf(answer: QuestRunAnswer): QuestRunOutcome {
  if (answer.ok) {
    captureQuestResult(answer.events);
    return answer.world
      ? { ok: true, arrival: { world: answer.world, events: answer.events } }
      : { ok: true };
  }
  const rejected = answer.events.find((event) => event.type === 'QUEST_REJECTED');
  const payload = rejected?.payload as { reason?: string } | undefined;
  return { ok: false, reason: payload?.reason ?? answer.code };
}

function announcePlace(): Promise<boolean> {
  const world = useWorldMapStore();
  if (!world.currentLocationKey || !world.currentMapId) return Promise.resolve(true);
  return ensurePresence({ locationKey: world.currentLocationKey, mapId: world.currentMapId });
}

async function send(type: string, payload: Record<string, unknown> = {}): Promise<QuestRunOutcome> {
  return outcomeOf(await sendQuestCommand(type, payload));
}

export async function startSeekerQuest(questId: string): Promise<QuestRunOutcome> {
  if (!(await announcePlace())) return { ok: false, reason: HERO_ELSEWHERE };
  return send('QUEST_ENTER', { questId });
}

export const stepQuest = (hex: IHexCoordinates) => send('QUEST_STEP', { hex });
export const stepQuestBack = () => send('QUEST_STEP_BACK');
export const openQuestChest = () => send('QUEST_OPEN_CHEST');
export const returnFromQuest = () => send('QUEST_RETURN');
export const giveUpQuest = () => send('QUEST_GIVE_UP');
export const pickUpQuestLoot = (hex: IHexCoordinates) => send('QUEST_PICKUP', { hex });

export const pauseQuest = () => send('QUEST_PAUSE');
