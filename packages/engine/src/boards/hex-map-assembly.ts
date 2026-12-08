import HexMapModel, { type TFogPolicy } from '../map/models/hex-map-model';
import type { TokenRegistry } from '../map/models/token-registry';
import { HexTileModel } from '../map/models/hex-tile-model';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type { IHexMapPlacement } from '../abstraction/hex-map-placement';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { Complexity } from '../enums/complexity';
import type { ResolvedCell } from './resolved-cell';
import { DEFAULT_TERRAIN } from './terrain';
import { coveredTokenId, drawnTokenId } from './token-ids';
import { placeToken } from '../world/token-commands';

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
  const map = new HexMapModel(input.tokens);
  map.width = input.boardColumns;
  map.height = input.boardRows;
  map.complexity = Complexity.NORMAL;
  map.fogPolicy = input.fogPolicy ?? 'FOG';
  map.tokenIds = { boardId: input.boardId, next: 1 };

  const tiles: HexTileModel[] = [];
  const placementGroups = new Map<string, IHexMapPlacement>();

  for (let rowIndex = 0; rowIndex < input.boardRows; rowIndex += 1) {
    for (let columnIndex = 0; columnIndex < input.boardColumns; columnIndex += 1) {
      const coordinates: IHexCoordinates = { columnIndex, rowIndex };
      const cell = input.cellAt(coordinates);
      if (!cell.exists) continue;

      const tile = new HexTileModel();
      tile.joinStore(map.tokens);
      tile.tileId = `${columnIndex}:${rowIndex}`;
      tile.coordinates = coordinates;
      tile.isRevealed = false;
      tile.terrain = cell.terrain ?? DEFAULT_TERRAIN;
      tile.exit = cell.exit;
      tile.regionId = cell.regionId;
      tile.hexBackgroundImagePath = input.background;

      if (cell.hexobject) {
        const { hexobjectKey, overrides, cover } = cell.hexobject;
        const id = drawnTokenId(input.boardId, coordinates);
        const object = HexObjectFactory.create(
          cover ? coveredTokenId(input.boardId, coordinates) : id,
          hexobjectKey,
          overrides,
        );
        if (cover) placeToken('CROUPIER', map, tile, object, 'COVERED');
        placeToken('CROUPIER', map, tile, cover ? HexObjectFactory.create(id, cover) : object);

        const placement = cover ? { hexobjectKey: cover } : { hexobjectKey, overrides };
        const groupKey = `${placement.hexobjectKey}:${JSON.stringify(placement.overrides ?? null)}`;
        const group = placementGroups.get(groupKey);
        if (group) {
          group.coordinates.push(coordinates);
        } else {
          placementGroups.set(groupKey, {
            hexobject: placement,
            coordinates: [coordinates],
          });
        }
      }

      tiles.push(tile);
    }
  }

  map.tiles = tiles;
  map.config = [...placementGroups.values()];

  return map;
}
