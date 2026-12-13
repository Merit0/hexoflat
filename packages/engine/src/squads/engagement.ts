import { z } from 'zod';

const coordinatesSchema = z.strictObject({
  columnIndex: z.number().int(),
  rowIndex: z.number().int(),
});

export const engagementSchema = z
  .strictObject({
    squadId: z.string().min(1),
    squadIds: z.array(z.string().min(1)).min(1),
    ambush: z.boolean(),
    heroAt: coordinatesSchema,
    heroIds: z.array(z.string().min(1)).min(1),
    startItems: z.record(z.string(), z.array(z.string())),
  })
  .refine(
    ({ squadId, squadIds }) =>
      squadIds[0] === squadId && new Set(squadIds).size === squadIds.length,
  );
export type Engagement = z.infer<typeof engagementSchema>;
export type EngagementSquads = Pick<Engagement, 'squadIds'>;

export const SQUAD_REJECTIONS = [
  'UNKNOWN_SQUAD',
  'NO_HERO',
  'NOT_ADJACENT',
  'ALREADY_SCOUTED',
  'BATTLE_OPEN',
  'NO_ENGAGEMENT',
  'BATTLE_NOT_ENDED',
] as const;
export type SquadRejection = (typeof SQUAD_REJECTIONS)[number];
