import { z } from 'zod';

const coordinatesSchema = z.object({
  columnIndex: z.number().int(),
  rowIndex: z.number().int(),
});

function legacySquadId(encounterId: string): string {
  const match = /^(.+)@(-?\d+)-(-?\d+)$/.exec(encounterId);
  if (!match) return encounterId;
  const [, contentId, column, row] = match;
  return `${column}:${row}:${contentId}`;
}

function fromLegacyEngagement(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object' || 'squadIds' in raw) return raw;
  if ('squadId' in raw && typeof raw.squadId === 'string')
    return { ...raw, squadIds: [raw.squadId] };
  if (!('encounterId' in raw) || typeof raw.encounterId !== 'string') return raw;
  const { encounterId, ...rest } = raw;
  const squadId = legacySquadId(encounterId);
  return { ...rest, squadId, squadIds: [squadId] };
}

const battleSquadSchema = z
  .object({
    coordinates: coordinatesSchema,
    hexobject: z.custom<object>((value) => typeof value === 'object' && value !== null),
  })
  .strict();
export type BattleSquad = z.infer<typeof battleSquadSchema>;

export const engagementSchema = z.preprocess(
  fromLegacyEngagement,
  z
    .object({
      squadId: z.string().min(1),
      squadIds: z.array(z.string().min(1)).min(1).optional(),
      ambush: z.boolean(),
      heroAt: coordinatesSchema,
      heroIds: z.array(z.string().min(1)).min(1),
      startItems: z.record(z.string(), z.array(z.string())).default({}),
      squads: z.array(battleSquadSchema).optional(),
    })
    .refine(
      ({ squadId, squadIds }) =>
        !squadIds || (squadIds[0] === squadId && new Set(squadIds).size === squadIds.length),
    ),
);
export type Engagement = z.infer<typeof engagementSchema>;
export type EngagementSquads = Pick<Engagement, 'squadId' | 'squadIds'>;

export function squadIdsOf(engagement: EngagementSquads): readonly string[] {
  return engagement.squadIds ?? [engagement.squadId];
}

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
