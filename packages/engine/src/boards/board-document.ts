import { z } from 'zod';
import type { ISerializedHexMap, ISerializedHexTile } from '../map/models/hex-map-model';
import { coordinateKey, parseCoordinateKey } from '../utils/hex-utils';
import { cellKeySchema } from './cell-key';
import { EXIT_SIDES } from './exits';
import { CELL_TYPE_IDS } from './cell-type';

export const boardDocumentCellSchema = z.strictObject({
  cellType: z.enum(CELL_TYPE_IDS).optional(),
  mapConnector: z.enum(EXIT_SIDES).optional(),
});
export type BoardDocumentCell = z.infer<typeof boardDocumentCellSchema>;

export const boardDocumentSchema = z.strictObject({
  cells: z.record(cellKeySchema, boardDocumentCellSchema),
});
export type BoardDocument = z.infer<typeof boardDocumentSchema>;

type BoardCells = Pick<ISerializedHexMap, 'cells'>;

export class BoardDocumentError extends Error {
  readonly code = 'BOARD_DOCUMENT_INVALID';

  constructor(message: string) {
    super(message);
    this.name = 'BoardDocumentError';
  }
}

function cellOf(tile: ISerializedHexTile): BoardDocumentCell {
  return {
    ...(tile.cellType ? { cellType: tile.cellType } : {}),
    ...(tile.mapConnector ? { mapConnector: tile.mapConnector } : {}),
  };
}

export function boardDocumentOf({ cells: tiles }: BoardCells): BoardDocument {
  const cells: BoardDocument['cells'] = {};
  for (const tile of tiles) cells[coordinateKey(tile.coordinates)] = cellOf(tile);
  return { cells };
}

function tileOf(key: string, cell: BoardDocumentCell): ISerializedHexTile {
  return {
    coordinates: parseCoordinateKey(key),
    ...(cell.cellType ? { cellType: cell.cellType } : {}),
    ...(cell.mapConnector ? { mapConnector: cell.mapConnector } : {}),
  };
}

export function boardJsonOf({ cells }: BoardDocument): BoardCells {
  return { cells: Object.entries(cells).map(([key, cell]) => tileOf(key, cell)) };
}
