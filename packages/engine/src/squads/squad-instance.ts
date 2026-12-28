import { z } from 'zod';

export const squadInstanceSchema = z.object({
  scouted: z.boolean().optional(),
  attempts: z.number().int().min(0).optional(),
  guards: z.string().min(1).optional(),
});
