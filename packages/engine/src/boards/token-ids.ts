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
    const object = tile.hexobject;
    if (!object) continue;
    object.id = drawnTokenId(boardId, tile.coordinates);
    tile.hexobject = object;
  }
}

export function stampPlacedTokenIds(
  map: HexMapModel,
  boardId: string,
): ReadonlyMap<string, string> {
  const renamed = new Map<string, string>();
  for (const tile of map.tiles) {
    const id = drawnTokenId(boardId, tile.coordinates);
    const top = tile.hexobject;
    const covered = tile.hiddenObject;
    for (const object of [top, covered]) {
      if (!object) continue;
      renamed.set(object.id, id);
      object.id = id;
    }
    tile.hexobject = top;
    tile.hiddenObject = covered;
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
