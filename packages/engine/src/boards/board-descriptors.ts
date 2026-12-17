import { z } from 'zod';
import { mapTierSchema } from '../tokens/token-keys';
import { assertNever } from '../utils/assert-never';

const staticBoardDescriptorSchema = z.strictObject({
  kind: z.literal('STATIC'),
  id: z.string().min(1),
  drawingHash: z.string().min(1).optional(),
});

const recipeBoardDescriptorSchema = z.strictObject({
  kind: z.literal('RECIPE'),
  recipeId: z.string().min(1),
  version: z.number().int(),
  seed: z.string(),
  params: z.record(z.string(), z.unknown()),
  attempt: z.number().int(),
});

export const boardDescriptorSchema = z.discriminatedUnion('kind', [
  staticBoardDescriptorSchema,
  recipeBoardDescriptorSchema,
]);

export const clientBoardDescriptorSchema = z.discriminatedUnion('kind', [
  staticBoardDescriptorSchema,
  recipeBoardDescriptorSchema.omit({ seed: true }).extend({
    params: z.strictObject({ tier: mapTierSchema.optional() }),
  }),
]);

export type BoardDescriptor = z.infer<typeof boardDescriptorSchema>;
export type StaticBoardDescriptor = Extract<BoardDescriptor, { kind: 'STATIC' }>;
export type RecipeBoardDescriptor = Extract<BoardDescriptor, { kind: 'RECIPE' }>;

export function keepsFogFromPlayer(descriptor: BoardDescriptor | null | undefined): boolean {
  if (!descriptor) return false;
  switch (descriptor.kind) {
    case 'STATIC':
    case 'RECIPE':
      return true;
    default:
      return assertNever(descriptor);
  }
}
