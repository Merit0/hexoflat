import { z } from 'zod';
import { isSquadKey } from '../squad-keys';
import { hexobjectKeySchema } from '../content-schema';

const target = z.union([
  z.strictObject({ columnIndex: z.number().int(), rowIndex: z.number().int() }),
  z.enum(['descent', 'entry-quest']),
]);

const entryQuestEffectSchema = z.discriminatedUnion('effectId', [
  z.strictObject({
    effectId: z.enum(['reveal-object', 'remove-object', 'clear-fog', 'unlock']),
    target,
  }),
  z.strictObject({
    effectId: z.literal('start-battle'),
    target,
    squad: hexobjectKeySchema.refine(isSquadKey).optional(),
  }),
]);

export const DelveEntryQuestSchema = z.strictObject({
  questId: z.string().min(1),
  effectsOnComplete: z
    .array(entryQuestEffectSchema)
    .default([{ effectId: 'reveal-object', target: 'descent' }]),
  effectsOnFail: z.array(entryQuestEffectSchema).optional(),
});

export type DelveEntryQuest = z.infer<typeof DelveEntryQuestSchema>;

const ENTRY_QUESTS = [
  { questId: 'seeker-1' },
  { questId: 'seeker-2' },
  { questId: 'seeker-3' },
] satisfies z.input<typeof DelveEntryQuestSchema>[];

export const DELVE_ENTRY_QUESTS: Readonly<Record<string, DelveEntryQuest>> = Object.fromEntries(
  ENTRY_QUESTS.map((entry) => [entry.questId, DelveEntryQuestSchema.parse(entry)]),
);
