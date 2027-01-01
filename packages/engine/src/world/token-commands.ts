import { EHexobjectGroup, type THexobject } from '../abstraction/hexobject-abstraction';
import { activeBehaviorOf } from './active-behavior';
import type { ExploredCells } from './cell-entry';
import { explorerOf } from './game-boards';
import { TokenRegistry } from './token-registry';
import type HexMapModel from '../map/models/hex-map-model';
import type { HexTileModel } from '../map/models/hex-tile-model';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { tokenCellsOf, type TokenCells } from './token-cells';
import { topOfStack } from './token-stack';

type TokenCell = Pick<HexTileModel, 'coordinates'>;

function isObjectInSight(token: THexobject): boolean {
  return !token.concealed && token.groupType !== EHexobjectGroup.HERO;
}

export function tokenOn(map: HexMapModel, tile: TokenCell): Readonly<THexobject> | null {
  const stack = TokenRegistry.required(map).stackAt(map, tile.coordinates);
  return stack.findLast(isObjectInSight) ?? null;
}

export function behaviorOn(map: HexMapModel, tile: TokenCell): Readonly<THexobject> | null {
  const token = tokenOn(map, tile);
  return token && activeBehaviorOf(token);
}

export function visibleTokensOn(map: HexMapModel, tile: TokenCell): Readonly<THexobject>[] {
  const stack = TokenRegistry.required(map).stackAt(map, tile.coordinates);
  return stack.filter(isObjectInSight);
}

export function concealedTokenOn(map: HexMapModel, tile: TokenCell): Readonly<THexobject> | null {
  const stack = TokenRegistry.required(map).stackAt(map, tile.coordinates);
  return stack.findLast(({ concealed }) => concealed) ?? null;
}

export function bottomTokenOn(map: HexMapModel, tile: TokenCell): Readonly<THexobject> | null {
  return TokenRegistry.required(map).stackAt(map, tile.coordinates)[0] ?? null;
}

export function tokenIdOn(map: HexMapModel, tile: TokenCell): string | null {
  return tokenOn(map, tile)?.id ?? null;
}

export function tokenAtHex(map: HexMapModel, at: IHexCoordinates): Readonly<THexobject> | null {
  return tokenOn(map, { coordinates: at });
}

export function tokenOnBoard(map: HexMapModel, id: string): Readonly<THexobject> | null {
  const registry = TokenRegistry.required(map);
  return registry.holds(map, id) ? registry.get(id) : null;
}

export function accessibleTokenOf(map: HexMapModel, id: string): Readonly<THexobject> | null {
  const token = tokenOnBoard(map, id);
  if (!token || token.concealed) return null;
  const registry = TokenRegistry.required(map);
  return topOfStack(registry.stackAt(map, registry.placeOf(id)!.at), token);
}

export function isCovered(map: HexMapModel, id: string): boolean {
  const top = accessibleTokenOf(map, id);
  return top !== null && top.id !== id;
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

export function tokensOnBoard(map: HexMapModel): Readonly<THexobject>[] {
  const registry = TokenRegistry.required(map);
  return registry.idsOn(map).map((id) => registry.get(id)!);
}
