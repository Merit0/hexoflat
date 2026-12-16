import HexMapModel, { type TFogPolicy } from '../map/models/hex-map-model';
import type { TokenRegistry } from '../map/models/token-registry';
import { HexTileModel } from '../map/models/hex-tile-model';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { Complexity } from '../enums/complexity';
import type { ResolvedCell } from './resolved-cell';
import { DEFAULT_TERRAIN } from './terrain';

export interface AssembleHexMapInput {
  boardId: string;
  tokens: TokenRegistry;
  boardColumns: number;
  boardRows: number;
  background: string;
  fogPolicy?: TFogPolicy;
  cellAt: (coord: IHexCoordinates) => ResolvedCell;
}

export function assembleHexMapModel(input: AssembleHexMapInput): HexMapModel {
  const map = input.tokens.adopt(new HexMapModel());
  map.width = input.boardColumns;
  map.height = input.boardRows;
  map.complexity = Complexity.NORMAL;
  map.fogPolicy = input.fogPolicy ?? 'FOG';
  map.tokenIds = { boardId: input.boardId, next: 1 };

  const tiles: HexTileModel[] = [];

  for (let rowIndex = 0; rowIndex < input.boardRows; rowIndex += 1) {
    for (let columnIndex = 0; columnIndex < input.boardColumns; columnIndex += 1) {
      const coordinates: IHexCoordinates = { columnIndex, rowIndex };
      const cell = input.cellAt(coordinates);
      if (!cell.exists) continue;

      const tile = new HexTileModel();
      tile.tileId = `${columnIndex}:${rowIndex}`;
      tile.coordinates = coordinates;
      tile.isRevealed = false;
      tile.terrain = cell.terrain ?? DEFAULT_TERRAIN;
      tile.exit = cell.exit;
      tile.regionId = cell.regionId;
      tile.hexBackgroundImagePath = input.background;

      tiles.push(tile);
    }
  }

  map.tiles = tiles;
  map.config = [];

  return map;
}
