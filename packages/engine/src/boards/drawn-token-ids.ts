import type HexMapModel from '../map/models/hex-map-model';
import { tokenIdOn } from '../world/token-commands';
import { drawnTokenId } from './token-ids';

export function assertDrawnTokenIds(map: HexMapModel, boardId: string): void {
  for (const tile of map.tiles) {
    if (tokenIdOn(map, tile, 'COVERED') !== null)
      throw new Error(`static board "${boardId}" draws a covered token`);
    const id = drawnTokenId(boardId, tile.coordinates);
    const held = tokenIdOn(map, tile);
    if (held !== null && held !== id)
      throw new Error(`static board "${boardId}" holds token "${held}" where "${id}" is drawn`);
  }
}
