import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { coordinateKey } from '../utils/hex-utils';

const PLAY_SERIAL = /:t(\d+)$/;

export function drawnTokenId(boardId: string, at: IHexCoordinates): string {
  return `${boardId}:${coordinateKey(at)}`;
}

export function coveredTokenId(boardId: string, at: IHexCoordinates): string {
  return `${drawnTokenId(boardId, at)}:covered`;
}

export function hoverId(at: IHexCoordinates): string {
  return drawnTokenId('hover', at);
}

export function playTokenId(boardId: string, serial: number): string {
  return `${boardId}:t${serial}`;
}

export function nextPlaySerial(boardId: string, ids: Iterable<string>): number {
  let highest = 0;
  for (const id of ids) {
    if (!id.startsWith(`${boardId}:`)) continue;
    const serial = PLAY_SERIAL.exec(id);
    if (serial) highest = Math.max(highest, Number(serial[1]));
  }
  return highest + 1;
}

interface PlacedTokens {
  tiles: readonly {
    coordinates: IHexCoordinates;
    hexobject?: { id: string } | null;
    hiddenObject?: { id: string } | null;
  }[];
}

export function cellAnchoredTokenIds<T extends PlacedTokens>(board: T): T {
  const cells = new Map<string, string>();
  for (const tile of board.tiles)
    for (const object of [tile.hexobject, tile.hiddenObject])
      if (object) cells.set(object.id, `@${coordinateKey(tile.coordinates)}`);
  const walk = (value: unknown): unknown => {
    if (typeof value === 'string') return cells.get(value) ?? value;
    if (Array.isArray(value)) return value.map(walk);
    if (value && typeof value === 'object')
      return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, walk(inner)]));
    return value;
  };
  return walk(board) as T;
}
