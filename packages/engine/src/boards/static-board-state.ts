import { z } from 'zod';
import type { THexobject } from '../abstraction/hexobject-abstraction';
import { Complexity } from '../enums/complexity';
import HexMapModel, {
  type ISerializedHexMap,
  type ISerializedHexTile,
} from '../map/models/hex-map-model';
import { coordinateKey } from '../utils/hex-utils';

export const STATIC_WORLD_FORMAT = 'static-board' as const;

const cellKeySchema = z.string().regex(/^\d+:\d+$/);

const savedObjectSchema = z.custom<THexobject>(
  (value) =>
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { id?: unknown }).id === 'string' &&
    typeof (value as { hexobjectKey?: unknown }).hexobjectKey === 'string',
);

const drawnTokenEntrySchema = z.strictObject({
  drawn: z.string().min(1),
  at: cellKeySchema.optional(),
  object: savedObjectSchema.optional(),
});
export type DrawnTokenEntry = z.infer<typeof drawnTokenEntrySchema>;

const addedTokenSchema = z.strictObject({ at: cellKeySchema, object: savedObjectSchema });
export type AddedToken = z.infer<typeof addedTokenSchema>;

const cellPatchSchema = z.record(z.string(), z.unknown());

export const staticBoardStateSchema = z.strictObject({
  schemaVersion: z.string().min(1),
  nextTokenSerial: z.number().int().min(1),
  revealed: z.array(z.unknown()),
  tokens: z.record(z.string(), z.unknown()),
  added: z.array(z.unknown()),
  cells: z.record(z.string(), z.unknown()),
});
export type StaticBoardState = z.infer<typeof staticBoardStateSchema>;

export type StaticBoardChanges = Omit<StaticBoardState, 'schemaVersion' | 'nextTokenSerial'>;

const CELL_FIELDS_OF_TOKENS = new Set(['hexobject', 'isRevealed', 'coordinates']);
const OPTIONAL_CELL_FIELDS = new Set([
  'hiddenObject',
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

function cellPatch(
  drawn: ISerializedHexTile,
  live: ISerializedHexTile,
): Record<string, unknown> | null {
  const fields = new Set([...Object.keys(drawn), ...Object.keys(live)]);
  const patch: Record<string, unknown> = {};
  for (const field of fields) {
    if (CELL_FIELDS_OF_TOKENS.has(field)) continue;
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
  const drawn = new Map<string, { at: string; object: THexobject }>();
  for (const tile of schema.tiles) {
    if (tile.hexobject) drawn.set(tile.hexobject.id, { at: cellOf(tile), object: tile.hexobject });
  }
  const tokens: Record<string, DrawnTokenEntry> = {};
  const added: AddedToken[] = [];
  const cells: Record<string, Record<string, unknown>> = {};
  const revealed: string[] = [];
  const claimed = new Set<string>();
  for (const tile of live.tiles) {
    const at = cellOf(tile);
    if (tile.isRevealed) revealed.push(at);
    const object = tile.hexobject;
    const base = object ? drawn.get(object.id) : undefined;
    if (object && base && !claimed.has(object.id)) {
      claimed.add(object.id);
      if (base.at !== at || !sameValue(base.object, object))
        tokens[object.id] = { drawn: base.object.hexobjectKey, at, object };
    } else if (object) {
      added.push({ at, object });
    }
    const drawnTile = drawnTiles.get(at);
    const patch = drawnTile ? cellPatch(drawnTile, tile) : null;
    if (patch) cells[at] = patch;
  }
  for (const [id, { object }] of drawn) {
    if (!claimed.has(id)) tokens[id] = { drawn: object.hexobjectKey };
  }
  return { revealed, tokens, added, cells };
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
): ISerializedHexMap {
  const map = structuredClone(schema);
  const tiles = new Map(map.tiles.map((tile) => [cellOf(tile), tile]));
  const drawnAt = new Map<string, ISerializedHexTile>();
  for (const tile of map.tiles) if (tile.hexobject) drawnAt.set(tile.hexobject.id, tile);

  const moved: AddedToken[] = [];
  for (const [id, raw] of Object.entries(state.tokens)) {
    const entry = drawnTokenEntrySchema.safeParse(raw);
    const tile = drawnAt.get(id);
    if (!entry.success) drop(`token ${id}: unreadable entry`);
    else if (!tile) drop(`token ${id}: no longer drawn`);
    else if (tile.hexobject?.hexobjectKey !== entry.data.drawn)
      drop(
        `token ${id}: drawn as ${String(tile.hexobject?.hexobjectKey)}, saved as ${entry.data.drawn}`,
      );
    else {
      tile.hexobject = null;
      const { at, object } = entry.data;
      if (at && object) moved.push({ at, object });
    }
  }

  const place = (token: AddedToken) => {
    const tile = tiles.get(token.at);
    if (!tile) return drop(`token ${token.object.id}: cell ${token.at} is not drawn`);
    if (tile.hexobject) return drop(`token ${token.object.id}: cell ${token.at} is taken`);
    const placed = { ...tile, hexobject: token.object };
    if (!hydrates(placed)) return drop(`token ${token.object.id}: cannot be read`);
    tile.hexobject = token.object;
  };
  moved.forEach(place);
  for (const raw of state.added) {
    const token = addedTokenSchema.safeParse(raw);
    if (token.success) place(token.data);
    else drop('added token: unreadable entry');
  }

  for (const [at, raw] of Object.entries(state.cells)) {
    const patch = cellPatchSchema.safeParse(raw);
    const tile = tiles.get(at);
    if (!patch.success) drop(`cell ${at}: unreadable entry`);
    else if (!tile) drop(`cell ${at}: not drawn`);
    else {
      const next = patched(
        tile,
        withDrawnSpawner(tile, patch.data, (reason) => drop(`cell ${at}: ${reason}`)),
      );
      if (!hydrates(next)) drop(`cell ${at}: cannot be read`);
      else replaceFields(tile, next);
    }
  }

  const revealed = new Set(state.revealed.filter((at) => typeof at === 'string'));
  for (const tile of map.tiles) tile.isRevealed = !!tile.isRevealed || revealed.has(cellOf(tile));
  return map;
}
