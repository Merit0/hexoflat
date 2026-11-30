import {
  SURFACE_LOCATION_KEYS,
  type SurfaceLocationKey,
} from '@hexoflat/engine/content/delves/index';
import { openDelveLevels, type DelvesState } from '@hexoflat/engine/delves/delve-record';
import type { LocationKey } from '@hexoflat/engine/registry/location-key';
import { readServerDocument, writeServerDocument } from '../expedition/expedition-store';
import type { Executor, Tx } from '../player/aggregate-store';

const INDEX_KEY = 'srv-index';

export interface WorldIndex {
  surface: Partial<Record<SurfaceLocationKey, string>>;
  delves: Record<string, string[]>;
}

type StoredIndex = Partial<Record<LocationKey, string>> & { delves?: Record<string, string[]> };

export async function readWorldIndex(exec: Executor, expeditionId: string): Promise<WorldIndex> {
  const raw = await readServerDocument(exec, expeditionId, INDEX_KEY);
  const stored = raw ? (JSON.parse(raw) as StoredIndex) : {};
  const surface = SURFACE_LOCATION_KEYS.flatMap((key) => {
    const mapId = stored[key];
    return mapId ? [[key, mapId] as const] : [];
  });
  return { surface: Object.fromEntries(surface), delves: stored.delves ?? {} };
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

export function mapIdsIn(index: WorldIndex): string[] {
  return [...Object.values(index.surface), ...Object.values(index.delves).flat()];
}
