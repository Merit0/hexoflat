import HexMapModel, { type TFogPolicy } from '../map/models/hex-map-model';
import { HexTileModel } from '../map/models/hex-tile-model';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type { ExitSide } from './exits';
import type { TerrainId } from './terrain';

export interface AssembledCell {
  readonly exists: boolean;
  readonly terrain?: TerrainId;
  readonly exit?: ExitSide;
  readonly regionId?: string;
}

export interface AssembleHexMapInput {
  boardId: string;
  mapId: string;
  boardColumns: number;
  boardRows: number;
  background: string;
  fogPolicy?: TFogPolicy;
  cellAt: (coord: IHexCoordinates) => AssembledCell;
}

export function assembleHexMapModel(input: AssembleHexMapInput): HexMapModel {
  const tiles: HexTileModel[] = [];

  for (let rowIndex = 0; rowIndex < input.boardRows; rowIndex += 1) {
    for (let columnIndex = 0; columnIndex < input.boardColumns; columnIndex += 1) {
      const coordinates: IHexCoordinates = { columnIndex, rowIndex };
      const cell = input.cellAt(coordinates);
      if (!cell.exists) continue;

      const tile = new HexTileModel({
        coordinates,
        terrain: cell.terrain,
        exit: cell.exit,
        regionId: cell.regionId,
      });
      tile.tileId = `${columnIndex}:${rowIndex}`;
      tile.isRevealed = false;
      tile.hexBackgroundImagePath = input.background;

      tiles.push(tile);
    }
  }

  return new HexMapModel({
    id: input.boardId,
    mapId: input.mapId,
    width: input.boardColumns,
    height: input.boardRows,
    fogPolicy: input.fogPolicy,
    cells: tiles,
  });
}
