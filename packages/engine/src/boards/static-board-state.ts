import { z } from 'zod';
import type HexMapModel from '../map/models/hex-map-model';
import { coordinateKey } from '../utils/hex-utils';
import { boardDocumentCellSchema } from './board-document';

export const STATIC_WORLD_FORMAT = 'static-board-cells-v2' as const;

const cellKeySchema = z.string().regex(/^\d+:\d+$/);
const cellStateSchema = z.strictObject({
  pendingAction: boardDocumentCellSchema.shape.pendingAction.unwrap(),
});

export const staticBoardStateSchema = z.strictObject({
  schemaVersion: z.string().min(1),
  revealed: z.array(cellKeySchema),
  cells: z.record(cellKeySchema, cellStateSchema),
});
export type StaticBoardState = z.infer<typeof staticBoardStateSchema>;

type StaticBoardChanges = Omit<StaticBoardState, 'schemaVersion'>;

export function staticBoardChangesOf(map: HexMapModel): StaticBoardChanges {
  const revealed: string[] = [];
  const cells: StaticBoardChanges['cells'] = {};
  for (const tile of map.cells) {
    const at = coordinateKey(tile.coordinates);
    if (tile.isRevealed) revealed.push(at);
    if (tile.pendingAction) cells[at] = { pendingAction: structuredClone(tile.pendingAction) };
  }
  return { revealed, cells };
}

export function applyStaticBoardState(
  map: HexMapModel,
  state: StaticBoardChanges,
  onMissingCell: (reason: string) => void,
): void {
  const tiles = new Map(map.cells.map((tile) => [coordinateKey(tile.coordinates), tile]));
  for (const [at, cell] of Object.entries(state.cells)) {
    const tile = tiles.get(at);
    if (tile) tile.pendingAction = structuredClone(cell.pendingAction);
    else onMissingCell('cell ' + at + ': not drawn');
  }
  for (const at of state.revealed) {
    const tile = tiles.get(at);
    if (tile) tile.isRevealed = true;
  }
}
