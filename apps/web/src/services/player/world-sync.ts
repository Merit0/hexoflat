import { clearBoardReveals } from '@/services/world/board-reveals';
import { parseBoardSnapshot, type BoardSnapshot } from '@/services/world/board-snapshot';

const documents = new Map<string, BoardSnapshot>();
const evicted = new Set<string>();

export function rememberServerWorld(snapshot: BoardSnapshot): void {
  documents.set(snapshot.locationKey, snapshot);
  evicted.delete(snapshot.locationKey);
}

export function cacheServerWorld(input: unknown): BoardSnapshot {
  const snapshot = parseBoardSnapshot(input);
  rememberServerWorld(snapshot);
  return snapshot;
}

export function cachedServerWorld(locationKey: string): BoardSnapshot | null {
  return documents.get(locationKey) ?? null;
}

export function forgetServerWorld(locationKey: string): void {
  documents.delete(locationKey);
}

export function evictStaleServerWorld(locationKey: string, boardId: string): void {
  if (documents.get(locationKey)?.boardId !== boardId) return;
  documents.delete(locationKey);
  evicted.add(locationKey);
}

export function wasEvicted(locationKey: string): boolean {
  return evicted.has(locationKey);
}

export function forgetAllServerWorlds(): void {
  documents.clear();
  evicted.clear();
}

export function resetWorldSync(): void {
  forgetAllServerWorlds();
  clearBoardReveals();
}
