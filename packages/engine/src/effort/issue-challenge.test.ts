import { describe, expect, it } from 'vitest';
import { generateHallQuestion, KNOWLEDGE_RULES } from '../knowledge/math';
import { sha256Hex } from '../utils/hash/sha256';
import { effortStateSchema, type EffortState } from './effort-state';
import { issueEffortChallenge } from './issue-challenge';

const SECRET = 'expedition-secret:map-1';
const input = {
  heroId: 'hero-1',
  secret: SECRET,
  mapId: 'map-1',
  from: { columnIndex: 2, rowIndex: 2 },
  target: { columnIndex: 3, rowIndex: 2 },
  history: {},
};

describe('an effort challenge', () => {
  it('is the Hall question of the same history and recent facts', () => {
    const history = { 'multiply:6:7': [false, false, true], 'divide:56:8': [false] };
    const recent = ['multiply:2:2', 'divide:6:3'];
    const { effort } = issueEffortChallenge(
      { issued: 4, recent, open: null },
      { ...input, history },
    );
    const hall = generateHallQuestion(sha256Hex(`${SECRET}:effort:hero-1`), 5, history, recent);
    const { operation, lhs, rhs, answer } = hall;
    expect(effort.open).toMatchObject({ operation, lhs, rhs, answer });
    expect(effort.recent).toEqual([...recent, hall.factKey]);
  });

  it('never repeats one of the recent facts and keeps the Hall length of that list', () => {
    let effort: EffortState | undefined;
    for (let n = 1; n <= 40; n += 1) {
      const recent = effort?.recent ?? [];
      effort = issueEffortChallenge(effort, input).effort;
      expect(recent).not.toContain(effort.recent.at(-1));
      expect(effort.recent.length).toBeLessThanOrEqual(KNOWLEDGE_RULES.hallRecentFacts);
      expect(effort.issued).toBe(n);
      expect(effortStateSchema.parse(effort)).toEqual(effort);
    }
  });

  it('tells the question and neither the answer nor the secret', () => {
    for (let n = 0; n < 40; n += 1) {
      const { effort, events } = issueEffortChallenge({ issued: n, recent: [], open: null }, input);
      const { challengeId, operation, lhs, rhs, target } = effort.open!;
      expect(events).toEqual([
        {
          type: 'EFFORT_CHALLENGE_ISSUED',
          payload: { heroId: 'hero-1', challengeId, target, question: { operation, lhs, rhs } },
        },
      ]);
      expect(JSON.stringify(events)).not.toContain(SECRET);
      expect(JSON.stringify(events)).not.toContain(sha256Hex(`${SECRET}:effort:hero-1`));
    }
  });
});
