import { z } from 'zod';
import type { THexobject } from '../abstraction/hexobject-abstraction';
import type { IHexResourceSpawner } from '../abstraction/hex-resource-spawner';
import type { IPendingTileAction } from '../abstraction/hex-tile-abstraction';
import { hexobjectKeySchema } from '../content/content-schema';
import { Complexity } from '../enums/complexity';
import type { IHexMapPlacement } from '../abstraction/hex-map-placement';
import type { ISerializedHexMap, ISerializedHexTile } from '../map/models/hex-map-model';
import { coordinateKey } from '../utils/hex-utils';
import { EXIT_SIDES } from './exits';
import { TERRAIN_IDS } from './terrain';

const cellKeySchema = z.string().regex(/^\d+:\d+$/);
const atSchema = z.strictObject({ columnIndex: z.number().int(), rowIndex: z.number().int() });
const stateSchema = z.record(z.string(), z.unknown());
const isRecord = (value: unknown) =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export const boardDocumentTokenSchema = z.strictObject({
  id: z.string().min(1),
  key: hexobjectKeySchema,
  at: atSchema,
  covered: z.literal(true).optional(),
  state: stateSchema,
});
export type BoardDocumentToken = z.infer<typeof boardDocumentTokenSchema>;

export const boardDocumentCellSchema = z.strictObject({
  imagePath: z.string().min(1).optional(),
  isRevealed: z.literal(true).optional(),
  movementBlocked: z.literal(true).optional(),
  resourceSpawner: z.custom<IHexResourceSpawner>(isRecord).optional(),
  pendingAction: z.custom<IPendingTileAction>(isRecord).optional(),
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
  config: z.array(z.custom<IHexMapPlacement>(isRecord)),
  fogPolicy: z.enum(['FOG', 'ALL_REVEALED']),
  cells: z.record(cellKeySchema, boardDocumentCellSchema),
  tokens: z.array(boardDocumentTokenSchema),
});
export type BoardDocument = z.infer<typeof boardDocumentSchema>;

export class BoardDocumentError extends Error {
  readonly code = 'BOARD_DOCUMENT_INVALID';

  constructor(message: string) {
    super(message);
    this.name = 'BoardDocumentError';
  }
}

export function documentTokenOf(
  object: THexobject,
  at: { columnIndex: number; rowIndex: number },
  covered: boolean,
): BoardDocumentToken {
  const { id, hexobjectKey, ...state } = structuredClone(object);
  return {
    id,
    key: hexobjectKey,
    at: { columnIndex: at.columnIndex, rowIndex: at.rowIndex },
    ...(covered ? { covered: true as const } : {}),
    state,
  };
}

export function objectOfDocumentToken(token: BoardDocumentToken): THexobject {
  return { ...structuredClone(token.state), id: token.id, hexobjectKey: token.key } as THexobject;
}

function cellOf(tile: ISerializedHexTile): BoardDocumentCell {
  return {
    ...(tile.imagePath ? { imagePath: tile.imagePath } : {}),
    ...(tile.isRevealed ? { isRevealed: true as const } : {}),
    ...(tile.movementBlocked ? { movementBlocked: true as const } : {}),
    ...(tile.resourceSpawner ? { resourceSpawner: structuredClone(tile.resourceSpawner) } : {}),
    ...(tile.pendingAction ? { pendingAction: structuredClone(tile.pendingAction) } : {}),
    ...(tile.terrain ? { terrain: tile.terrain } : {}),
    ...(tile.exit ? { exit: tile.exit } : {}),
    ...(tile.regionId ? { regionId: tile.regionId } : {}),
    ...(tile.secretPathNumber ? { secretPathNumber: { ...tile.secretPathNumber } } : {}),
  };
}

export function boardDocumentOf(json: ISerializedHexMap): BoardDocument {
  const cells: BoardDocument['cells'] = {};
  const tokens: BoardDocumentToken[] = [];
  for (const tile of json.tiles) {
    const at = tile.coordinates!;
    cells[coordinateKey(at)] = cellOf(tile);
    if (tile.hexobject) tokens.push(documentTokenOf(tile.hexobject, at, false));
    if (tile.hiddenObject) tokens.push(documentTokenOf(tile.hiddenObject, at, true));
  }
  return {
    name: json.name,
    width: json.width,
    height: json.height,
    complexity: json.complexity,
    config: structuredClone(json.config),
    fogPolicy: json.fogPolicy ?? 'FOG',
    cells,
    tokens,
  };
}

function coordinatesOf(key: string): { columnIndex: number; rowIndex: number } {
  const [columnIndex, rowIndex] = key.split(':').map(Number);
  return { columnIndex, rowIndex };
}

function tileOf(key: string, cell: BoardDocumentCell): ISerializedHexTile {
  return {
    imagePath: cell.imagePath ?? '',
    coordinates: coordinatesOf(key),
    isRevealed: cell.isRevealed ?? false,
    hexobject: null,
    ...(cell.movementBlocked ? { movementBlocked: true } : {}),
    resourceSpawner: cell.resourceSpawner ?? null,
    pendingAction: cell.pendingAction ?? null,
    ...(cell.terrain ? { terrain: cell.terrain } : {}),
    ...(cell.exit ? { exit: cell.exit } : {}),
    ...(cell.regionId ? { regionId: cell.regionId } : {}),
    ...(cell.secretPathNumber ? { secretPathNumber: { ...cell.secretPathNumber } } : {}),
  };
}

export function boardJsonOf(document: BoardDocument): ISerializedHexMap {
  const tiles = new Map(
    Object.entries(document.cells).map(([key, cell]) => [key, tileOf(key, cell)]),
  );
  for (const token of document.tokens) {
    const tile = tiles.get(coordinateKey(token.at));
    if (!tile) throw new BoardDocumentError(`Token ${token.id} stands on a missing cell`);
    const slot = token.covered ? 'hiddenObject' : 'hexobject';
    if (tile[slot]) throw new BoardDocumentError(`Token ${token.id} shares its cell slot`);
    tile[slot] = objectOfDocumentToken(token);
  }
  return {
    name: document.name,
    width: document.width,
    height: document.height,
    complexity: document.complexity,
    config: structuredClone(document.config),
    fogPolicy: document.fogPolicy,
    tiles: [...tiles.values()],
  };
}
