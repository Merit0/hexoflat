import { z } from 'zod';
import { hexobjectKeySchema } from '../content/content-schema';
import type HexMapModel from '../map/models/hex-map-model';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { coordinateKey } from '../utils/hex-utils';
import { TERRAIN_IDS } from './terrain';
import { tokenOn } from '../world/token-commands';

export const boardTokenSchema = z.strictObject({
  id: z.string().min(1),
  key: hexobjectKeySchema,
  at: z.strictObject({ columnIndex: z.number().int(), rowIndex: z.number().int() }),
});
export type BoardToken = z.infer<typeof boardTokenSchema>;

export const boardFieldSchema = z.strictObject({
  cells: z.record(z.string(), z.enum(TERRAIN_IDS)),
  tokens: z.array(boardTokenSchema),
});
export type BoardField = z.infer<typeof boardFieldSchema>;
export type BoardFieldInput = z.input<typeof boardFieldSchema>;

export function boardFieldOf(map: HexMapModel): BoardField {
  const cells: BoardField['cells'] = {};
  const tokens: BoardToken[] = [];
  for (const tile of map.cells) {
    cells[coordinateKey(tile.coordinates)] = tile.terrain;
    const object = tokenOn(map, tile);
    if (object)
      tokens.push({ id: object.id, key: object.hexobjectKey, at: { ...tile.coordinates } });
  }
  return { cells, tokens };
}

export type FieldToken<F extends BoardFieldInput> = F['tokens'][number];

export function tokensAt<F extends BoardFieldInput>(
  field: F,
  at: IHexCoordinates,
): FieldToken<F>[] {
  return field.tokens.filter(
    (token) => token.at.columnIndex === at.columnIndex && token.at.rowIndex === at.rowIndex,
  );
}
