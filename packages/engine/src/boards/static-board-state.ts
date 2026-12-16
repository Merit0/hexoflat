import { z } from 'zod';
import { Complexity } from '../enums/complexity';
import HexMapModel, {
  type ISerializedHexMap,
  type ISerializedHexTile,
} from '../map/models/hex-map-model';
import { coordinateKey } from '../utils/hex-utils';
import { BoardDocumentError, boardDocumentCellSchema } from './board-document';

export const STATIC_WORLD_FORMAT = 'static-board-cells' as const;

const cellFields = boardDocumentCellSchema.shape;
const cellPatchSchema = z.strictObject({
  imagePath: z.string().optional(),
  tileKey: z.string().nullable().optional(),
  movementBlocked: z.literal(true).nullable().optional(),
  resourceSpawner: cellFields.resourceSpawner.nullable(),
  pendingAction: cellFields.pendingAction.nullable(),
  terrain: cellFields.terrain.nullable(),
  exit: cellFields.exit.nullable(),
  regionId: cellFields.regionId.nullable(),
  secretPathNumber: cellFields.secretPathNumber.nullable(),
});
type CellPatch = z.infer<typeof cellPatchSchema>;
const cellKeySchema = z.string().regex(/^\d+:\d+$/);

export const staticBoardStateSchema = z.strictObject({
  schemaVersion: z.string().min(1),
  nextTokenSerial: z.number().int().min(1),
  revealed: z.array(cellKeySchema),
  cells: z.record(cellKeySchema, cellPatchSchema),
});
export type StaticBoardState = z.infer<typeof staticBoardStateSchema>;

export type StaticBoardChanges = Omit<StaticBoardState, 'schemaVersion' | 'nextTokenSerial'>;

const UNPATCHED_CELL_FIELDS = new Set(['isRevealed', 'coordinates']);
const OPTIONAL_CELL_FIELDS = new Set([
  'movementBlocked',
  'terrain',
  'exit',
  'regionId',
  'secretPathNumber',
]);

function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, field: unknown) =>
    field && typeof field === 'object' && !Array.isArray(field)
      ? Object.fromEntries(
          Object.entries(field as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)),
        )
      : field,
  );
}

const sameValue = (a: unknown, b: unknown) => canonical(a ?? null) === canonical(b ?? null);

const cellOf = (tile: ISerializedHexTile): string => coordinateKey(tile.coordinates!);

function cellPatch(drawn: ISerializedHexTile, live: ISerializedHexTile): CellPatch | null {
  const fields = new Set([...Object.keys(drawn), ...Object.keys(live)]);
  const patch: Record<string, unknown> = {};
  for (const field of fields) {
    if (UNPATCHED_CELL_FIELDS.has(field)) continue;
    const before = (drawn as Record<string, unknown>)[field];
    const after = (live as Record<string, unknown>)[field];
    if (!sameValue(before, after)) patch[field] = after ?? null;
  }
  return Object.keys(patch).length ? patch : null;
}

export function diffStaticBoard(
  schema: ISerializedHexMap,
  live: ISerializedHexMap,
): StaticBoardChanges {
  const drawnTiles = new Map(schema.tiles.map((tile) => [cellOf(tile), tile]));
  const cells: Record<string, CellPatch> = {};
  const revealed: string[] = [];
  for (const tile of live.tiles) {
    const at = cellOf(tile);
    if (tile.isRevealed) revealed.push(at);
    const drawnTile = drawnTiles.get(at);
    const patch = drawnTile ? cellPatch(drawnTile, tile) : null;
    if (patch) cells[at] = patch;
  }
  return { revealed, cells };
}

function hydrates(tile: ISerializedHexTile): boolean {
  try {
    HexMapModel.fromJSON(
      { name: '', width: 0, height: 0, complexity: Complexity.NORMAL, config: [], tiles: [tile] },
      0,
      { keepUseActions: true },
    );
    return true;
  } catch {
    return false;
  }
}

function patched(tile: ISerializedHexTile, patch: Record<string, unknown>): ISerializedHexTile {
  const next: Record<string, unknown> = { ...tile };
  for (const [field, value] of Object.entries(patch)) {
    if (value === null && OPTIONAL_CELL_FIELDS.has(field)) delete next[field];
    else next[field] = value;
  }
  return next;
}

function spawnedKey(spawner: unknown): unknown {
  return (spawner as { proto?: { hexobjectKey?: unknown } } | null)?.proto?.hexobjectKey;
}

function withDrawnSpawner(
  tile: ISerializedHexTile,
  patch: Record<string, unknown>,
  drop: (reason: string) => void,
): Record<string, unknown> {
  if (!('resourceSpawner' in patch)) return patch;
  if (spawnedKey(tile.resourceSpawner) === spawnedKey(patch.resourceSpawner)) return patch;
  drop('the regrowth timer belongs to a token that is no longer drawn');
  const kept = { ...patch };
  delete kept.resourceSpawner;
  return kept;
}

function replaceFields(tile: ISerializedHexTile, next: ISerializedHexTile): void {
  const fields = tile as Record<string, unknown>;
  for (const field of Object.keys(fields)) delete fields[field];
  Object.assign(fields, next);
}

export function applyStaticBoardState(
  schema: ISerializedHexMap,
  state: StaticBoardChanges,
  drop: (reason: string) => void,
  drawingChanged: boolean,
): ISerializedHexMap {
  const map = structuredClone(schema);
  const tiles = new Map(map.tiles.map((tile) => [cellOf(tile), tile]));
  const incompatibleChange = (reason: string) => {
    if (!drawingChanged) throw new BoardDocumentError(reason);
    drop(reason);
  };

  for (const [at, patch] of Object.entries(state.cells)) {
    const tile = tiles.get(at);
    if (!tile) incompatibleChange(`cell ${at}: not drawn`);
    else {
      const next = patched(
        tile,
        withDrawnSpawner(tile, patch, (reason) => drop(`cell ${at}: ${reason}`)),
      );
      if (!hydrates(next)) throw new BoardDocumentError(`cell ${at}: cannot be read`);
      replaceFields(tile, next);
    }
  }

  const revealed = new Set(state.revealed);
  for (const tile of map.tiles) tile.isRevealed = !!tile.isRevealed || revealed.has(cellOf(tile));
  return map;
}
