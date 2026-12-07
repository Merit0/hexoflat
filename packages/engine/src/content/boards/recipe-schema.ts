import { locationDimensionSchema } from '../../dimensions/dimensions';
import { z } from 'zod';
import { hexobjectKeySchema } from '../content-schema';
import { BOARD_COLUMNS, BOARD_ROWS } from '../../boards/board-size';
import { BiomeSchema, BoardFogSchema } from './schemas';

export const STAGE_NAMES = ['form', 'relief', 'bounds', 'gates', 'objects', 'checks'] as const;
export type StageName = (typeof STAGE_NAMES)[number];

export const PieceParamsSchema = z
  .object({
    kind: z.string().min(1),
    streamId: z
      .string()
      .regex(/^[a-z0-9][a-z0-9-]{0,63}$/)
      .optional(),
  })
  .passthrough();
export type PieceParams = z.infer<typeof PieceParamsSchema>;

const stageSchema = z.array(PieceParamsSchema);

export const RecipeSchema = z
  .strictObject({
    id: z.string().min(1),
    dimension: locationDimensionSchema,
    foreignPlacements: z.array(hexobjectKeySchema).default([]),
    version: z.number().int().min(1).optional(),
    kind: z.enum(['static', 'generated']),
    layout: z.enum(['world', 'extended']).default('world'),
    frame: z.strictObject({
      columns: z.number().int().min(1).max(64),
      rows: z.number().int().min(1).max(64),
    }),
    visibleArea: z
      .strictObject({
        columns: z.number().int().min(1).max(64),
        rows: z.number().int().min(1).max(64),
      })
      .optional(),
    biome: BiomeSchema.optional(),
    background: z.string(),
    fog: BoardFogSchema.default('SIGHT'),
    willZone: z.enum(['paid', 'free']).optional(),
    entryObject: hexobjectKeySchema.optional(),
    fallbackSeed: z.string().optional(),
    params: z.record(z.string(), z.unknown()).default({}),
    stages: z.strictObject({
      form: stageSchema,
      relief: stageSchema.default([]),
      bounds: stageSchema.default([]),
      gates: stageSchema.default([]),
      objects: stageSchema.default([]),
      checks: stageSchema.default([]),
    }),
  })
  .refine((recipe) => (recipe.kind === 'static') === (recipe.version === undefined), {
    message: 'A generated recipe has a version; a static recipe is versioned by its drawing hash',
    path: ['version'],
  })
  .refine(
    (recipe) =>
      recipe.layout === 'extended' ||
      (recipe.frame.columns <= BOARD_COLUMNS && recipe.frame.rows <= BOARD_ROWS),
    { message: 'World recipes must fit the world board frame', path: ['frame'] },
  )
  .refine(
    ({ frame, visibleArea }) =>
      !visibleArea || (visibleArea.columns <= frame.columns && visibleArea.rows <= frame.rows),
    { message: 'The visible area must fit the frame', path: ['visibleArea'] },
  );
export type BoardRecipe = z.infer<typeof RecipeSchema>;
export type BoardRecipeInput = z.input<typeof RecipeSchema>;
