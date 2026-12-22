import { z } from 'zod';
import { Complexity } from '../enums/complexity';
import type { ISerializedHexMap, ISerializedHexTile } from '../map/models/hex-map-model';
import { coordinateKey, parseCoordinateKey } from '../utils/hex-utils';
import { EXIT_SIDES } from './exits';
import { TERRAIN_IDS } from './terrain';

const cellKeySchema = z.string().regex(/^\d+:\d+$/);

export const boardDocumentCellSchema = z.strictObject({
  imagePath: z.string().min(1).optional(),
  isRevealed: z.literal(true).optional(),
  movementBlocked: z.literal(true).optional(),
  terrain: z.enum(TERRAIN_IDS).optional(),
  exit: z.enum(EXIT_SIDES).optional(),
  regionId: z.string().min(1).optional(),
  secretPathNumber: z.strictObject({ value: z.number(), hint: z.boolean() }).optional(),
});
export type BoardDocumentCell = z.infer<typeof boardDocumentCellSchema>;

export const boardDocumentSchema = z.strictObject({
  name: z.string(),
  width: z.number().int().nonnegative(),
  height: z.number().int().nonnegative(),
  complexity: z.enum(Complexity),
  fogPolicy: z.enum(['FOG', 'ALL_REVEALED']),
  cells: z.record(cellKeySchema, boardDocumentCellSchema),
});
export type BoardDocument = z.infer<typeof boardDocumentSchema>;

export class BoardDocumentError extends Error {
  readonly code = 'BOARD_DOCUMENT_INVALID';

  constructor(message: string) {
    super(message);
    this.name = 'BoardDocumentError';
  }
}

function cellOf(tile: ISerializedHexTile): BoardDocumentCell {
  return {
    ...(tile.imagePath ? { imagePath: tile.imagePath } : {}),
    ...(tile.isRevealed ? { isRevealed: true as const } : {}),
    ...(tile.movementBlocked ? { movementBlocked: true as const } : {}),
    ...(tile.terrain ? { terrain: tile.terrain } : {}),
    ...(tile.exit ? { exit: tile.exit } : {}),
    ...(tile.regionId ? { regionId: tile.regionId } : {}),
    ...(tile.secretPathNumber ? { secretPathNumber: { ...tile.secretPathNumber } } : {}),
  };
}

export function boardDocumentOf(json: ISerializedHexMap): BoardDocument {
  const cells: BoardDocument['cells'] = {};
  for (const tile of json.tiles) cells[coordinateKey(tile.coordinates!)] = cellOf(tile);
  return {
    name: json.name,
    width: json.width,
    height: json.height,
    complexity: json.complexity,
    fogPolicy: json.fogPolicy ?? 'FOG',
    cells,
  };
}

function tileOf(key: string, cell: BoardDocumentCell): ISerializedHexTile {
  return {
    imagePath: cell.imagePath ?? '',
    coordinates: parseCoordinateKey(key),
    isRevealed: cell.isRevealed ?? false,
    ...(cell.movementBlocked ? { movementBlocked: true } : {}),
    ...(cell.terrain ? { terrain: cell.terrain } : {}),
    ...(cell.exit ? { exit: cell.exit } : {}),
    ...(cell.regionId ? { regionId: cell.regionId } : {}),
    ...(cell.secretPathNumber ? { secretPathNumber: { ...cell.secretPathNumber } } : {}),
  };
}

export function boardJsonOf(document: BoardDocument): ISerializedHexMap {
  const tiles = Object.entries(document.cells).map(([key, cell]) => tileOf(key, cell));
  return {
    name: document.name,
    width: document.width,
    height: document.height,
    complexity: document.complexity,
    fogPolicy: document.fogPolicy,
    tiles,
  };
}
