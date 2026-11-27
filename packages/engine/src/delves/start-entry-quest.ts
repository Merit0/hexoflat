import type { ProgressState } from '../aggregates/progress-state';
import { DELVE_LOCATION } from '../content/delves';
import { spendWill } from '../knowledge/will';
import { ALL_QUESTS } from '../quests/all-quests';
import { seekerFieldView, type SeekerEntrance } from '../quests/cloned-field';
import type { QuestDefinition } from '../quests/quest-definition';
import { enterQuest } from '../quests/seeker-actions';
import { reject, type SeekerResult } from '../quests/seeker-result';

export function startDelveEntryQuest(
  progress: ProgressState,
  questId: string,
  entrance: SeekerEntrance,
  seed: string,
): SeekerResult {
  const definition = ALL_QUESTS[questId];
  if (definition?.objective.kind !== 'expedition' || definition.accept.kind !== 'will')
    return reject(progress, questId, 'UNKNOWN_QUEST');
  const local: QuestDefinition = {
    ...definition,
    locations: [DELVE_LOCATION],
    mapObjectPlacement: undefined,
  };
  const knowledge = { ...progress.knowledge };
  const price = spendWill(knowledge, definition.accept.amount, 'quest', `quest:${questId}`);
  if (!price.ok) return { ok: false, reason: 'INSUFFICIENT_WILL', events: price.events };
  const result = enterQuest(
    {
      ...progress,
      knowledge,
      quests: { active: [{ questId, progress: 0, state: 'active' }], done: {} },
    },
    {
      questId,
      catalogue: { [questId]: local },
      seed,
      board: seekerFieldView(entrance.field),
      start: entrance.start,
      field: entrance.field,
      atBoard: true,
      hasRun: false,
    },
  );
  if (!result.ok) return result;
  return {
    ...result,
    progress: { ...result.progress, quests: progress.quests },
    events: [...price.events, ...result.events],
  };
}
