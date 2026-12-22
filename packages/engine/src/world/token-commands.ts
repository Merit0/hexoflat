import type { THexobject } from '../abstraction/hexobject-abstraction';
import { TokenRegistry } from '../map/models/token-registry';
import type HexMapModel from '../map/models/hex-map-model';
import type { HexTileModel } from '../map/models/hex-tile-model';
import type { BoardCells } from '../boards/board-queries';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';

type TokenCell = Pick<HexTileModel, 'coordinates'>;

export function tokenOn(map: HexMapModel, tile: TokenCell): THexobject | null {
  const stack = TokenRegistry.required(map).stackAt(map, tile.coordinates);
  return stack.findLast(({ concealed }) => !concealed) ?? null;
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

export function boardCellsWithTokens(map: HexMapModel): BoardCells<HexTileModel> {
  const registry = TokenRegistry.of(map);
  if (!registry) return { cells: map.cells };
  return { cells: map.cells, stackAt: (cell) => registry.stackAt(map, cell.coordinates) };
}

export function tokensOnBoard(map: HexMapModel): THexobject[] {
  const registry = TokenRegistry.required(map);
  return registry.idsOn(map).map((id) => registry.get(id)!);
}
