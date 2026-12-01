import { z } from 'zod';
import { EDimension, locationDimensionSchema } from '../dimensions/dimensions';
import {
  BOARD_CATALOGUE,
  DIMENSION_MAIN_BOARD,
  type BoardCatalogueRow,
  type BoardRole,
  type LocationBoardRow,
} from '../content/boards/board-catalogue';
import { BoardCatalogueError } from '../boards/board-catalogue-error';

type Catalogue = typeof BOARD_CATALOGUE;
type BoardIdWhere<T> = {
  [K in keyof Catalogue]: Catalogue[K] extends T ? K : never;
}[keyof Catalogue];

export type BoardId = keyof Catalogue;
export type LocationKey = BoardIdWhere<{ location: true }>;
export type CampLocationKey = BoardIdWhere<{ location: true; role: 'camp' }>;
export type DelveLocationKey = BoardIdWhere<{ location: true; role: 'delve' }>;
export type SurfaceLocationKey = Exclude<LocationKey, DelveLocationKey>;

const ROWS: Readonly<Record<string, BoardCatalogueRow>> = BOARD_CATALOGUE;

function checkRow(id: string, row: BoardCatalogueRow): void {
  const drawn = row.location ? row.drawing?.id : undefined;
  if (row.recipe.id !== id || (drawn !== undefined && drawn !== id))
    throw new BoardCatalogueError(
      'BOARD_ID_MISMATCH',
      `board "${id}" has recipe "${row.recipe.id}" and drawing "${drawn}"`,
    );
  if (row.recipe.dimension !== row.dimension)
    throw new BoardCatalogueError(
      'BOARD_ID_MISMATCH',
      `board "${id}" is in ${row.dimension}, its recipe in ${row.recipe.dimension}`,
    );
}

for (const [id, row] of Object.entries(ROWS)) checkRow(id, row);

export const LOCATION_KEYS = Object.keys(ROWS).filter((id) => ROWS[id].location) as LocationKey[];

export function isLocationKey(key: string): key is LocationKey {
  return (LOCATION_KEYS as readonly string[]).includes(key);
}

export function locationRow(key: string): LocationBoardRow {
  const row = Object.hasOwn(ROWS, key) ? ROWS[key] : undefined;
  if (!row?.location) throw new BoardCatalogueError('UNKNOWN_BOARD', `no location "${key}"`);
  return row;
}

export function boardRoleOf(key: string): BoardRole | null {
  return Object.hasOwn(ROWS, key) ? ROWS[key].role : null;
}

export function isCampLocation(key: string | null | undefined): key is CampLocationKey {
  return !!key && isLocationKey(key) && ROWS[key].role === 'camp';
}

export function isDelveLocation(key: string | null | undefined): key is DelveLocationKey {
  return !!key && isLocationKey(key) && ROWS[key].role === 'delve';
}

export function isSurfaceLocation(key: LocationKey): key is SurfaceLocationKey {
  return !isDelveLocation(key);
}

function onlyLocationWith<K extends LocationKey>(role: BoardRole): K {
  const found = LOCATION_KEYS.filter((key) => ROWS[key].role === role);
  if (found.length !== 1)
    throw new BoardCatalogueError(
      'BOARD_ROLE_NOT_UNIQUE',
      `expected one ${role} location, found [${found.join(', ')}]`,
    );
  return found[0] as K;
}

export const CAMP_LOCATION = onlyLocationWith<CampLocationKey>('camp');
export const DELVE_LOCATION = onlyLocationWith<DelveLocationKey>('delve');
export const SURFACE_LOCATION_KEYS = LOCATION_KEYS.filter(isSurfaceLocation);

const MAIN_BOARDS: Partial<Record<EDimension, string>> = DIMENSION_MAIN_BOARD;

for (const [dimension, key] of Object.entries(MAIN_BOARDS) as [EDimension, string][]) {
  const row = key && isLocationKey(key) ? ROWS[key] : undefined;
  if (row?.role !== 'surface' || row.dimension !== dimension)
    throw new BoardCatalogueError(
      'MAIN_BOARD_INVALID',
      `main board "${key}" of ${dimension} is no surface location of that dimension`,
    );
}

export function mainBoardOf(dimension: EDimension): SurfaceLocationKey {
  const key = MAIN_BOARDS[dimension];
  if (!key) throw new BoardCatalogueError('MAIN_BOARD_INVALID', `${dimension} has no main board`);
  return key as SurfaceLocationKey;
}

export const LOCATION_DIMENSIONS = Object.fromEntries(
  LOCATION_KEYS.map((key) => [key, ROWS[key].dimension]),
) as Record<LocationKey, EDimension>;

export const locationDimensionsSchema = z.record(z.enum(LOCATION_KEYS), locationDimensionSchema);

locationDimensionsSchema.parse(LOCATION_DIMENSIONS);
