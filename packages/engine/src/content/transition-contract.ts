import { z } from 'zod';
import type { BoardRole } from './boards/board-catalogue';

export const TRANSITION_ORIGIN_ROLES = [
  'camp',
  'surface',
  'delve',
  'battlefield',
  'quest',
] as const satisfies readonly BoardRole[];

export const TransitionTargetSchema = z.discriminatedUnion('source', [
  z.strictObject({ source: z.literal('BOARD'), board: z.string().min(1) }),
  z.strictObject({ source: z.literal('DELVE') }),
  z.strictObject({ source: z.literal('LEVEL_DOWN') }),
  z.strictObject({ source: z.literal('LEVEL_UP'), orphanBoard: z.string().min(1) }),
  z.strictObject({ source: z.literal('VISIT_EXIT') }),
]);
export type TransitionTarget = z.infer<typeof TransitionTargetSchema>;
export type TransitionTargetSource = TransitionTarget['source'];

export const TRANSITION_ARRIVALS = ['RETURN_GATE', 'VISIT'] as const;
export type TransitionArrival = (typeof TRANSITION_ARRIVALS)[number];

export const ARRIVAL_OF_SOURCE: Record<TransitionTargetSource, TransitionArrival> = {
  BOARD: 'RETURN_GATE',
  DELVE: 'VISIT',
  LEVEL_DOWN: 'VISIT',
  LEVEL_UP: 'VISIT',
  VISIT_EXIT: 'VISIT',
};

export const TransitionContractSchema = z
  .strictObject({
    from: z.array(z.enum(TRANSITION_ORIGIN_ROLES)).min(1),
    to: TransitionTargetSchema,
    arrival: z.enum(TRANSITION_ARRIVALS),
    crossesDimension: z.literal(true).optional(),
  })
  .refine((contract) => contract.arrival === ARRIVAL_OF_SOURCE[contract.to.source], {
    message: 'the arrival does not fit the target source',
  });
export type TransitionContract = z.infer<typeof TransitionContractSchema>;

export const TransitionOverridesSchema = z.strictObject({
  transitionBoard: z.string().min(1).optional(),
  transitionCrossesDimension: z.literal(true).optional(),
});
export type TransitionOverrides = z.infer<typeof TransitionOverridesSchema>;

export function withTransitionOverrides(
  contract: TransitionContract,
  overrides: Record<string, unknown> | undefined,
): TransitionContract {
  const parsed = TransitionOverridesSchema.safeParse({
    transitionBoard: overrides?.transitionBoard,
    transitionCrossesDimension: overrides?.transitionCrossesDimension,
  });
  if (!parsed.success) return contract;
  const { transitionBoard, transitionCrossesDimension } = parsed.data;
  return {
    ...contract,
    ...(transitionBoard && contract.to.source === 'BOARD'
      ? { to: { source: 'BOARD' as const, board: transitionBoard } }
      : {}),
    ...(transitionCrossesDimension ? { crossesDimension: true as const } : {}),
  };
}
