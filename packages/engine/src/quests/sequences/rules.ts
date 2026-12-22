import { z } from 'zod';

const IntSchema = z.number().int();

const ParamSpecSchema = z.union([
  IntSchema,
  z.object({ min: IntSchema, max: IntSchema }).refine((r) => r.min <= r.max),
  z.array(IntSchema).min(1),
]);

export const RulePoolEntrySchema = z
  .object({
    kind: z.string().min(1),
    weight: IntSchema.min(1).default(1),
    params: z.record(z.string(), ParamSpecSchema),
  })
  .strict();
