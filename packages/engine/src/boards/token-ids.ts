import type HexMapModel from '../map/models/hex-map-model';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { coordinateKey } from '../utils/hex-utils';

const PLAY_SERIAL = /:t(\d+)$/;

export function drawnTokenId(boardId: string, at: IHexCoordinates): string {
  return `${boardId}:${coordinateKey(at)}`;
}

export function playTokenId(boardId: string, serial: number): string {
  return `${boardId}:t${serial}`;
}

export function stampDrawnTokenIds(map: HexMapModel, boardId: string): void {
  for (const tile of map.tiles) {
    if (tile.hiddenObject) throw new Error(`static board "${boardId}" draws a covered token`);
    if (tile.hexobject) tile.hexobject.id = drawnTokenId(boardId, tile.coordinates);
  }
}

export function stampPlacedTokenIds(
  map: HexMapModel,
  boardId: string,
): ReadonlyMap<string, string> {
  const renamed = new Map<string, string>();
  for (const tile of map.tiles) {
    const id = drawnTokenId(boardId, tile.coordinates);
    for (const object of [tile.hexobject, tile.hiddenObject]) {
      if (!object) continue;
      renamed.set(object.id, id);
      object.id = id;
    }
  }
  return renamed;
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
