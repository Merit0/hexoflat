import { locationDimensionSchema } from '../../dimensions/dimensions';
import { z } from 'zod';
import { stackLimitOf } from '../content-accessors';
import { isContentKey } from '../content-keys';
import { hexobjectKeySchema } from '../content-schema';
import { TransitionOverridesSchema } from '../transition-contract';
import { BOARD_COLUMNS, BOARD_ROWS } from '../../boards/board-size';
import { parseBoardRow } from '../../boards/board-rows';
import { terrainFromSymbol } from '../../boards/terrain';

const LEGEND_LETTER = /^[A-Z0-9]$/;

export const BOARD_FOG_MODES = ['SIGHT', 'NONE'] as const;
export const BoardFogSchema = z.enum(BOARD_FOG_MODES);
export type BoardFog = z.infer<typeof BoardFogSchema>;

export const LegendOverridesSchema = z.strictObject({
  delveProfileId: z.string().min(1).optional(),
  ...TransitionOverridesSchema.shape,
});
export type LegendOverrides = z.infer<typeof LegendOverridesSchema>;

export function refineInstances(
  keys: readonly (string | undefined)[],
  instances: number,
  ctx: z.RefinementCtx,
): void {
  for (const key of keys) {
    if (!isContentKey(key)) continue;
    const max = stackLimitOf(key);
    if (instances <= max) continue;
    const message = `${instances} instances of "${key}" exceed its stack of ${max}`;
    ctx.addIssue({ code: 'custom', path: ['instances'], message });
  }
}

export const LegendEntrySchema = z
  .strictObject({
    hexobjectKey: hexobjectKeySchema,
    replacement: hexobjectKeySchema.optional(),
    overrides: LegendOverridesSchema.optional(),
    instances: z.number().int().positive().optional(),
  })
  .superRefine(({ hexobjectKey, replacement, instances = 1 }, ctx) => {
    refineInstances([hexobjectKey, replacement], instances, ctx);
  });
export type LegendEntry = z.input<typeof LegendEntrySchema>;

const rowsSchema = z
  .array(z.string())
  .max(BOARD_ROWS)
  .refine((rows) => rows.every((row) => parseBoardRow(row).length <= BOARD_COLUMNS), {
    message: `a row has more than ${BOARD_COLUMNS} cells`,
  });

const legendSymbolSchema = z
  .string()
  .refine((symbol) => LEGEND_LETTER.test(symbol) || terrainFromSymbol(symbol) !== null);
const legendSchema = z.record(legendSymbolSchema, LegendEntrySchema);

export const StaticBoardDrawingSchema = z.object({
  id: z.string().min(1),
  dimension: locationDimensionSchema,
  background: z.string(),
  fog: BoardFogSchema.optional(),
  arrival: z
    .strictObject({
      columnIndex: z.number().int().nonnegative(),
      rowIndex: z.number().int().nonnegative(),
    })
    .optional(),
  legend: legendSchema,
  rows: rowsSchema,
});
export type StaticBoardDrawing = z.input<typeof StaticBoardDrawingSchema>;

export const BOARD_BIOMES = ['CAVE', 'CRYPT'] as const;
export const BiomeSchema = z.enum(BOARD_BIOMES);
export type Biome = z.infer<typeof BiomeSchema>;
