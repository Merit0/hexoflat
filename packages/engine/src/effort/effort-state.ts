import { z } from 'zod';
import { KNOWLEDGE_RULES, type MathQuestion } from '../knowledge/math';

const hexSchema = z.strictObject({
  columnIndex: z.number().int().min(0).max(255),
  rowIndex: z.number().int().min(0).max(255),
});

export const effortChallengeSchema = z.strictObject({
  challengeId: z.string().min(1).max(160),
  mapId: z.string().min(1).max(128),
  from: hexSchema,
  target: hexSchema,
  operation: z.enum(['multiply', 'divide']),
  lhs: z.number().int().positive(),
  rhs: z.number().int().positive(),
  answer: z.number().int().positive(),
});
export type EffortChallenge = z.infer<typeof effortChallengeSchema>;

export const effortStateSchema = z.strictObject({
  issued: z.number().int().nonnegative(),
  recent: z.array(z.string()).max(KNOWLEDGE_RULES.hallRecentFacts),
  open: effortChallengeSchema.nullable(),
});
export type EffortState = z.infer<typeof effortStateSchema>;

export type EffortQuestion = Pick<MathQuestion, 'operation' | 'lhs' | 'rhs'>;

export interface EffortChallengeView {
  challengeId: string;
  target: EffortChallenge['target'];
  question: EffortQuestion;
}

export function emptyEffort(): EffortState {
  return { issued: 0, recent: [], open: null };
}

export function effortChallengeView(challenge: EffortChallenge): EffortChallengeView {
  const { challengeId, target, operation, lhs, rhs } = challenge;
  return { challengeId, target: { ...target }, question: { operation, lhs, rhs } };
}
