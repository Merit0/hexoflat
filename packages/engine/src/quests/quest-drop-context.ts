import type { ContainerTokenSource } from '../containers/create-container';
import { sha256Hex } from '../utils/hash/sha256';
import type { QuestRun } from './quest-state';

const QUEST_RUN_ID_LENGTH = 32;

export function questRunId(run: Pick<QuestRun, 'seed'>): string {
  return sha256Hex(`quest-run:${run.seed}`).slice(0, QUEST_RUN_ID_LENGTH);
}

export function questTokenSource(run: Pick<QuestRun, 'seed'>): ContainerTokenSource {
  return { seed: run.seed, scope: [questRunId(run)] };
}
