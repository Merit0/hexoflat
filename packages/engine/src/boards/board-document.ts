import { z } from 'zod';
import { Complexity } from '../enums/complexity';
import type { ISerializedHexMap, ISerializedHexTile } from '../map/models/hex-map-model';
import { coordinateKey, parseCoordinateKey } from '../utils/hex-utils';
import { cellKeySchema } from './cell-key';
import { EXIT_SIDES } from './exits';
import { TERRAIN_IDS } from './terrain';

export const boardDocumentCellSchema = z.strictObject({
  isRevealed: z.literal(true).optional(),
  cellType: z.enum(TERRAIN_IDS).optional(),
  mapConnector: z.enum(EXIT_SIDES).optional(),
});
export type BoardDocumentCell = z.infer<typeof boardDocumentCellSchema>;

export const boardDocumentSchema = z.strictObject({
  name: z.string(),
  width: z.number().int().nonnegative(),
  height: z.number().int().nonnegative(),
  complexity: z.enum(Complexity),
  background: z.string(),
  fogPolicy: z.enum(['FOG', 'ALL_REVEALED']),
  cells: z.record(cellKeySchema, boardDocumentCellSchema),
});
export type BoardDocument = z.infer<typeof boardDocumentSchema>;

const serializedTileSchema = z.strictObject({
  coordinates: z.strictObject({
    columnIndex: z.number().int().nonnegative(),
    rowIndex: z.number().int().nonnegative(),
  }),
  isRevealed: z.boolean().optional(),
  cellType: z.enum(TERRAIN_IDS).optional(),
  mapConnector: z.enum(EXIT_SIDES).optional(),
});

export const serializedHexMapSchema: z.ZodType<ISerializedHexMap> = z.strictObject({
  ...boardDocumentSchema.omit({ cells: true }).shape,
  tiles: z.array(serializedTileSchema),
});

export class BoardDocumentError extends Error {
  readonly code = 'BOARD_DOCUMENT_INVALID';

  constructor(message: string) {
    super(message);
    this.name = 'BoardDocumentError';
  }
}

function cellOf(tile: ISerializedHexTile): BoardDocumentCell {
  return {
    ...(tile.isRevealed ? { isRevealed: true as const } : {}),
    ...(tile.cellType ? { cellType: tile.cellType } : {}),
    ...(tile.mapConnector ? { mapConnector: tile.mapConnector } : {}),
  };
}

export function boardDocumentOf(json: ISerializedHexMap): BoardDocument {
  const cells: BoardDocument['cells'] = {};
  for (const tile of json.tiles) cells[coordinateKey(tile.coordinates)] = cellOf(tile);
  return {
    name: json.name,
    width: json.width,
    height: json.height,
    complexity: json.complexity,
    background: json.background,
    fogPolicy: json.fogPolicy ?? 'FOG',
    cells,
  };
}

function tileOf(key: string, cell: BoardDocumentCell): ISerializedHexTile {
  return {
    coordinates: parseCoordinateKey(key),
    isRevealed: cell.isRevealed ?? false,
    ...(cell.cellType ? { cellType: cell.cellType } : {}),
    ...(cell.mapConnector ? { mapConnector: cell.mapConnector } : {}),
  };
}

export function boardJsonOf(document: BoardDocument): ISerializedHexMap {
  const tiles = Object.entries(document.cells).map(([key, cell]) => tileOf(key, cell));
  return {
    name: document.name,
    width: document.width,
    height: document.height,
    complexity: document.complexity,
    background: document.background,
    fogPolicy: document.fogPolicy,
    tiles,
  };
}
