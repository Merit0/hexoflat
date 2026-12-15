import {
  installQuestEntrances,
  isStaleSuspendedRun,
  parseQuestRunDoc,
  questEntrancePlacementIsValid,
  type ProgressState,
} from '@hexoflat/engine';
import { deleteServerDocument, readServerDocument } from '../expedition/expedition-store';
import type { Tx } from '../player/aggregate-store';
import { loadWorldDocument, saveWorldDocument } from '../world/world-documents';
import { mapIdsIn, readWorldIndex } from '../world/world-index';

export class QuestEntrancePlacementError extends Error {
  readonly code = 'NO_ROOM_FOR_QUEST_ENTRANCE';
}

export async function reconcileQuestWorld(
  tx: Tx,
  expeditionId: string,
  progress: ProgressState,
  now: number,
  requiredEntrance?: string,
): Promise<void> {
  const rawQuest = await readServerDocument(tx, expeditionId, 'srv-quest');
  if (rawQuest !== null && isStaleSuspendedRun(parseQuestRunDoc(rawQuest), progress))
    await deleteServerDocument(tx, expeditionId, 'srv-quest');
  const index = await readWorldIndex(tx, expeditionId);
  for (const mapId of mapIdsIn(index)) {
    const world = await loadWorldDocument(tx, {
      expeditionId,
      heroId: progress.knowledge.heroId,
      mapId,
      now,
      presence: progress.presence,
    });
    if (!world) continue;
    const changed = installQuestEntrances(world, progress);
    if (requiredEntrance && !questEntrancePlacementIsValid(world, progress, requiredEntrance))
      throw new QuestEntrancePlacementError('No reachable tile for the quest entrance');
    if (!changed) continue;
    await saveWorldDocument(tx, expeditionId, world);
  }
}
