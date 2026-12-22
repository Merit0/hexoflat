import HexMapModel, { type TFogPolicy } from '../map/models/hex-map-model';
import { HexTileModel } from '../map/models/hex-tile-model';
import { parseCoordinateKey } from '../utils/hex-utils';
import type { ExitSide } from './exits';
import type { CellTypeId } from './cell-type';

export interface AssembledCell {
  readonly exists: boolean;
  readonly cellType?: CellTypeId;
  readonly mapConnector?: ExitSide;
}

export interface AssembleHexMapInput {
  boardId: string;
  mapId: string;
  boardColumns: number;
  boardRows: number;
  background: string;
  fogPolicy?: TFogPolicy;
  cells: Iterable<[string, AssembledCell]>;
}

function inReadingOrder(first: HexTileModel, second: HexTileModel): number {
  return (
    first.coordinates.rowIndex - second.coordinates.rowIndex ||
    first.coordinates.columnIndex - second.coordinates.columnIndex
  );
}

export function assembleHexMapModel(input: AssembleHexMapInput): HexMapModel {
  const tiles = [...input.cells]
    .filter(([, { exists }]) => exists)
    .map(
      ([key, { cellType, mapConnector }]) =>
        new HexTileModel({ coordinates: parseCoordinateKey(key), cellType, mapConnector }),
    )
    .sort(inReadingOrder);

  return new HexMapModel({
    id: input.boardId,
    mapId: input.mapId,
    width: input.boardColumns,
    height: input.boardRows,
    background: input.background,
    fogPolicy: input.fogPolicy,
    cells: tiles,
  });
}
