import { EHexobjectGroup, type THexobject } from '../abstraction/hexobject-abstraction';
import type { ExploredCells } from '../boards/board-queries';
import { explorerOf } from './game-boards';
import { TokenRegistry } from './token-registry';
import type HexMapModel from '../map/models/hex-map-model';
import type { HexTileModel } from '../map/models/hex-tile-model';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { tokenCellsOf, type TokenCells } from './token-cells';

type TokenCell = Pick<HexTileModel, 'coordinates'>;

function isObjectInSight({ concealed, groupType }: THexobject): boolean {
  return !concealed && groupType !== EHexobjectGroup.HERO;
}

export function tokenOn(map: HexMapModel, tile: TokenCell): THexobject | null {
  const stack = TokenRegistry.required(map).stackAt(map, tile.coordinates);
  return stack.findLast(isObjectInSight) ?? null;
}

export function concealedTokenOn(map: HexMapModel, tile: TokenCell): THexobject | null {
  const stack = TokenRegistry.required(map).stackAt(map, tile.coordinates);
  return stack.findLast(({ concealed }) => concealed) ?? null;
}

export function bottomTokenOn(map: HexMapModel, tile: TokenCell): THexobject | null {
  return TokenRegistry.required(map).stackAt(map, tile.coordinates)[0] ?? null;
}

export function tokenIdOn(map: HexMapModel, tile: TokenCell): string | null {
  return tokenOn(map, tile)?.id ?? null;
}

export function tokenAtHex(map: HexMapModel, at: IHexCoordinates): THexobject | null {
  return tokenOn(map, { coordinates: at });
}

export function tokenOnBoard(map: HexMapModel, id: string): THexobject | null {
  const registry = TokenRegistry.required(map);
  return registry.holds(map, id) ? registry.get(id) : null;
}

export function tokenCellOf(map: HexMapModel, id: string): HexTileModel | null {
  const place = TokenRegistry.required(map).placeOf(id);
  return place?.board === map ? (map.tileAt(place.at) ?? null) : null;
}

export function exploredCellsOf(map: HexMapModel): ExploredCells<HexTileModel> {
  const explorer = explorerOf(map);
  return { cells: map.cells, isExplored: ({ coordinates }) => explorer.isExplored(coordinates) };
}

export function boardCellsWithTokens(
  map: HexMapModel,
): TokenCells<HexTileModel> & ExploredCells<HexTileModel> {
  const registry = TokenRegistry.required(map);
  return {
    ...tokenCellsOf(map.cells, (cell) => registry.stackAt(map, cell.coordinates)),
    ...exploredCellsOf(map),
  };
}

export function tokensOnBoard(map: HexMapModel): THexobject[] {
  const registry = TokenRegistry.required(map);
  return registry.idsOn(map).map((id) => registry.get(id)!);
}
