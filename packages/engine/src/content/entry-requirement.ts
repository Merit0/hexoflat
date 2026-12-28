import { z } from 'zod';
import { locationDimensionSchema } from '../dimensions/dimensions';

export const EntryRequirementSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('TELEPORT'),
    refusal: z.enum(['TELEPORT_LOCKED', 'ANGELS_ONLY']),
    freeFrom: locationDimensionSchema.optional(),
  }),
]);
export type EntryRequirement = z.infer<typeof EntryRequirementSchema>;
