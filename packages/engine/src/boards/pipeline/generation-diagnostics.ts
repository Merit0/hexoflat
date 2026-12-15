import { z } from 'zod';

export const boardRejectionCodeSchema = z.enum([
  'NO_ENTRY',
  'ENTRY_NO_FLOOR',
  'OBJECT_UNREACHABLE',
  'TOO_FEW_REGIONS',
  'REGION_TOO_SMALL',
  'DISCONNECTED_FLOOR',
  'OCCUPIED_CORNER',
  'UNLINKED_REGIONS_TOUCH',
  'REQUIRED_RULE_SHORT',
  'NO_WAY_UP',
  'GATE_WATCHED',
  'HAZARDS_OUT_OF_RANGE',
  'TOO_FEW_LEDGES',
  'COVER_OUT_OF_RANGE',
  'TOO_FEW_PUSH_COMBOS',
  'FOREIGN_DIMENSION',
]);

const attemptFields = { attempt: z.number().int().nonnegative(), fallback: z.boolean() };
const boardAttemptSchema = z.discriminatedUnion('outcome', [
  z.strictObject({ ...attemptFields, outcome: z.literal('accepted') }),
  z.strictObject({
    ...attemptFields,
    outcome: z.literal('rejected'),
    check: z.string().min(1),
    code: boardRejectionCodeSchema,
    reason: z.string().min(1),
  }),
]);

export const boardGenerationSchema = z.strictObject({
  recipeId: z.string().min(1),
  recipeVersion: z.number().int().positive(),
  pipelineVersion: z.number().int().positive(),
  tracedCells: z.number().int().nonnegative(),
  attempts: z.array(boardAttemptSchema).min(1),
  hash: z.string().regex(/^[a-f0-9]{64}$/),
});

export type BoardRejectionCode = z.infer<typeof boardRejectionCodeSchema>;
export type BoardAttempt = z.infer<typeof boardAttemptSchema>;
export type BoardGeneration = z.infer<typeof boardGenerationSchema>;

export function projectBoardGeneration({
  recipeId,
  recipeVersion,
  pipelineVersion,
  tracedCells,
  hash,
  attempts,
}: BoardGeneration) {
  return {
    recipeId,
    recipeVersion,
    pipelineVersion,
    tracedCells,
    hash,
    attempts: attempts.map((record) => {
      const { attempt, fallback, outcome } = record;
      return outcome === 'rejected'
        ? { attempt, fallback, outcome, check: record.check, code: record.code }
        : { attempt, fallback, outcome };
    }),
  };
}
