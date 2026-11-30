import { z } from 'zod';
import { RulePoolEntrySchema } from '../../quests/sequences/rules';
import { locationDimensionSchema } from '../../dimensions/dimensions';
import { KNOWLEDGE_RULES } from '../../knowledge/math';
import { mapTierSchema } from '../../tokens/token-keys';
import { hexobjectKeySchema } from '../content-schema';
import { delveSquadPlacementSchema, squadSpotSchema } from '../boards/squad-placement-schema';

export const MAX_DELVE_WILL = KNOWLEDGE_RULES.maxCapacity;

const CHANCE = /^(0|[1-9]\d*)\/([1-9]\d*)$/;

export const delveChanceSchema = z.string().refine((value) => {
  const match = CHANCE.exec(value);
  return !!match && Number(match[1]) <= Number(match[2]);
}, 'a chance is "a/b" with 0 <= a <= b and b >= 1');

const idSchema = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);

const willSchema = z.number().int().min(1).max(MAX_DELVE_WILL);

function ordered([min, max]: [number, number]): boolean {
  return min <= max;
}

export const entryPuzzleSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('secret-path'),
    hintSteps: z.number().int().min(2).max(4),
    rulePool: z.array(RulePoolEntrySchema).min(1),
  }),
]);

export type EntryPuzzle = z.infer<typeof entryPuzzleSchema>;

export const DelveProfileSchema = z.strictObject({
  id: idSchema,
  version: z.number().int().min(1),
  dimension: locationDimensionSchema,
  kind: z.enum(['dungeon']),
  tier: mapTierSchema,
  caveLevels: z
    .tuple([z.number().int().min(0), z.number().int().min(0)])
    .refine(ordered, 'caveLevels min is above max'),
  entryRecipe: idSchema,
  caveRecipe: idSchema,
  bossRecipe: idSchema,
  squadSpacing: z.number().int().min(1),
  squads: z
    .array(delveSquadPlacementSchema.extend({ bossSpot: squadSpotSchema.optional() }))
    .min(1)
    .refine((squads) => squads.filter(({ guardsChest }) => guardsChest).length <= 1, {
      message: 'only one squad can guard the chest',
    }),
  boss: z.strictObject({ squad: hexobjectKeySchema }),
  entryPuzzle: entryPuzzleSchema,
  transitionQuestChance: delveChanceSchema,
  chestChance: delveChanceSchema,
  guardedChestChance: delveChanceSchema,
  cooldownDays: z.number().int().min(1),
  recommendedCapacity: willSchema,
  willTarget: z.tuple([willSchema, willSchema]).refine(ordered, 'willTarget min is above max'),
  allowForeign: z.array(hexobjectKeySchema),
});

export type DelveProfile = z.infer<typeof DelveProfileSchema>;
