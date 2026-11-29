import { z } from 'zod';
import { hexobjectKeySchema } from '../content-schema';

export const squadSpotSchema = z.enum(['treasure', 'chokepoint', 'dead-end', 'deep']);

export const delveSquadPlacementSchema = z.strictObject({
  squad: hexobjectKeySchema,
  spot: squadSpotSchema,
  minSteps: z.number().int().min(1),
  guardsChest: z.boolean().optional(),
});

export const delveRosterSchema = z.strictObject({
  spacing: z.number().int().min(1),
  place: z.array(delveSquadPlacementSchema).min(1),
});
