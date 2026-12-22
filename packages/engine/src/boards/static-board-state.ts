import { z } from 'zod';
import type HexMapModel from '../map/models/hex-map-model';
import { coordinateKey } from '../utils/hex-utils';
import { cellKeySchema } from './cell-key';

export const STATIC_WORLD_FORMAT = 'static-board-cells-v3' as const;

export const staticBoardStateSchema = z.strictObject({
  schemaVersion: z.string().min(1),
  revealed: z.array(cellKeySchema),
});
export type StaticBoardState = z.infer<typeof staticBoardStateSchema>;

type StaticBoardChanges = Omit<StaticBoardState, 'schemaVersion'>;

export function staticBoardChangesOf(map: HexMapModel): StaticBoardChanges {
  return {
    revealed: map.cells
      .filter(({ isRevealed }) => isRevealed)
      .map(({ coordinates }) => coordinateKey(coordinates)),
  };
}

export function applyStaticBoardState(
  map: HexMapModel,
  state: StaticBoardChanges,
  onMissing: (reason: string) => void,
): void {
  const tiles = new Map(map.cells.map((tile) => [coordinateKey(tile.coordinates), tile]));
  for (const at of state.revealed) {
    const tile = tiles.get(at);
    if (tile) tile.isRevealed = true;
    else onMissing(`revealed cell ${at}`);
  }
}
