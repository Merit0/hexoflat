import { z } from 'zod';
import { openDelveLevels, type DelvesState } from '@hexoflat/engine/delves/delve-record';
import {
  DELVE_LOCATION,
  SURFACE_LOCATION_KEYS,
  type LocationKey,
  type SurfaceLocationKey,
} from '@hexoflat/engine/registry/location-key';
import {
  parseSaveDocument,
  SaveDocumentInvalidError,
  SaveFormatUnsupportedError,
} from '@hexoflat/engine/world/save-document-error';
import { readServerDocument, writeServerDocument } from '../expedition/expedition-store';
import type { Executor, Tx } from '../player/aggregate-store';

const INDEX_KEY = 'srv-index';

export interface WorldIndex {
  surface: Partial<Record<SurfaceLocationKey, string>>;
  delves: Record<string, string[]>;
}

const mapIdSchema = z.string().min(1);
const surfaceShape = Object.fromEntries(
  SURFACE_LOCATION_KEYS.map((key) => [key, mapIdSchema.optional()]),
) as Record<SurfaceLocationKey, z.ZodOptional<typeof mapIdSchema>>;
const storedIndexSchema = z.strictObject({
  ...surfaceShape,
  delves: z.record(z.string(), z.array(mapIdSchema)),
});

export async function readWorldIndex(exec: Executor, expeditionId: string): Promise<WorldIndex> {
  const raw = await readServerDocument(exec, expeditionId, INDEX_KEY);
  if (raw === null) return { surface: {}, delves: {} };
  const value = parseSaveDocument(raw, INDEX_KEY);
  if (!Object.hasOwn(value, 'delves') || Object.hasOwn(value, DELVE_LOCATION)) {
    throw new SaveFormatUnsupportedError(INDEX_KEY);
  }
  const parsed = storedIndexSchema.safeParse(value);
  if (!parsed.success) throw new SaveDocumentInvalidError(INDEX_KEY, parsed.error);
  const stored = parsed.data;
  const surface = SURFACE_LOCATION_KEYS.flatMap((key) => {
    const mapId = stored[key];
    return mapId ? [[key, mapId] as const] : [];
  });
  return { surface: Object.fromEntries(surface), delves: stored.delves };
}

export async function writeWorldIndex(
  tx: Tx,
  expeditionId: string,
  index: WorldIndex,
): Promise<void> {
  const { surface, delves } = index;
  await writeServerDocument(tx, expeditionId, INDEX_KEY, JSON.stringify({ ...surface, delves }));
}

export function withDelvesOf(index: WorldIndex, delves: DelvesState | undefined): WorldIndex {
  return { surface: index.surface, delves: openDelveLevels(delves) };
}

export function ownerMapOf({ surface, delves }: WorldIndex, boardId: string): LocationKey | null {
  const drawn = SURFACE_LOCATION_KEYS.find((key) => surface[key] === boardId);
  if (drawn) return drawn;
  return Object.values(delves).flat().includes(boardId) ? DELVE_LOCATION : null;
}

export function mapIdsIn(index: WorldIndex): string[] {
  return [...Object.values(index.surface), ...Object.values(index.delves).flat()];
}
