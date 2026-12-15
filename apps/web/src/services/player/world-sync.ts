import { GameBoards } from '@hexoflat/engine/world/game-boards';
import type { LocationKey } from '@hexoflat/engine/registry/location-key';
import {
  deserializeClientWorld,
  type ClientWorldSnapshot,
  type ClientWorld,
} from '@hexoflat/engine/world/server-world';
import { clearBoardReveals } from '@/services/world/board-reveals';

const documents = new Map<string, string>();
const evicted = new Set<string>();

let game: GameBoards | undefined;
const loadedIds = new Map<LocationKey, string>();

export function openClientWorld(document: ClientWorldSnapshot): ClientWorld {
  game ??= new GameBoards();
  const previous = loadedIds.get(document.locationKey);
  const served = game.replace(previous, (tokens) =>
    deserializeClientWorld(document, Date.now(), { tokens }),
  );
  game.tokenEvents.drain();
  loadedIds.set(served.locationKey, served.mapId);
  return served;
}

function mapIdOf(json: string): string | null {
  try {
    const parsed = JSON.parse(json) as { mapId?: unknown };
    return typeof parsed.mapId === 'string' ? parsed.mapId : null;
  } catch {
    return null;
  }
}

export function cacheServerWorld(locationKey: string, json: string): void {
  documents.set(locationKey, json);
  evicted.delete(locationKey);
}

export function cachedWorldJson(locationKey: string): string | null {
  return documents.get(locationKey) ?? null;
}

export function forgetServerWorld(locationKey: string): void {
  documents.delete(locationKey);
}

export function evictStaleServerWorld(locationKey: string, mapId: string): void {
  const json = documents.get(locationKey);
  if (!json || mapIdOf(json) !== mapId) return;
  documents.delete(locationKey);
  evicted.add(locationKey);
}

export function wasEvicted(locationKey: string): boolean {
  return evicted.has(locationKey);
}

export function forgetAllServerWorlds(): void {
  documents.clear();
  evicted.clear();
  for (const id of loadedIds.values()) game?.unload(id);
  loadedIds.clear();
}

export function resetWorldSync(): void {
  forgetAllServerWorlds();
  game = undefined;
  clearBoardReveals();
}
