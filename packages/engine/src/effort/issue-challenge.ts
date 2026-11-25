import type { DomainEvent } from '../commands/types';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { generateHallQuestion, KNOWLEDGE_RULES } from '../knowledge/math';
import type { KnowledgeState } from '../knowledge/state';
import { sha256Hex } from '../utils/hash/sha256';
import {
  effortChallengeView,
  emptyEffort,
  type EffortChallenge,
  type EffortState,
} from './effort-state';

export interface EffortChallengeInput {
  heroId: string;
  secret: string;
  mapId: string;
  from: IHexCoordinates;
  target: IHexCoordinates;
  history: KnowledgeState['history'];
}

export function issueEffortChallenge(
  previous: EffortState | undefined,
  input: EffortChallengeInput,
): { effort: EffortState; events: DomainEvent[] } {
  const { heroId, secret, mapId, from, target, history } = input;
  const { issued, recent } = previous ?? emptyEffort();
  const serial = issued + 1;
  const seed = sha256Hex(`${secret}:effort:${heroId}`);
  const { operation, lhs, rhs, answer, factKey } = generateHallQuestion(
    seed,
    serial,
    history,
    recent,
  );
  const open: EffortChallenge = {
    challengeId: `effort:${heroId}:${serial}`,
    mapId,
    from: { ...from },
    target: { columnIndex: target.columnIndex, rowIndex: target.rowIndex },
    operation,
    lhs,
    rhs,
    answer,
  };
  return {
    effort: {
      issued: serial,
      recent: [...recent, factKey].slice(-KNOWLEDGE_RULES.hallRecentFacts),
      open,
    },
    events: [
      { type: 'EFFORT_CHALLENGE_ISSUED', payload: { heroId, ...effortChallengeView(open) } },
    ],
  };
}
