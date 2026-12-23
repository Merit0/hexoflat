import HexMapModel from '../map/models/hex-map-model';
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
  cells: Iterable<[string, AssembledCell]>;
}

export function assembleHexMapModel(input: AssembleHexMapInput): HexMapModel {
  return new HexMapModel({
    id: input.boardId,
    mapId: input.mapId,
    cells: [...input.cells]
      .filter(([, { exists }]) => exists)
      .map(([key, { cellType, mapConnector }]) => ({
        coordinates: parseCoordinateKey(key),
        cellType,
        mapConnector,
      })),
  });
}
