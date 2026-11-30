import { sha256Hex } from '../utils/hash/sha256';
import type { SerializedWorld } from './server-world';
import type { TileDiff } from './tile-diff';
import { squadWatchRadius } from '../squads/squad-vision';
import { EHexCollision } from '../abstraction/hexobject-abstraction';

interface SquadBlock {
  members: string[];
  watcher: boolean;
}

function squadOf(tile: object): { creature: Record<string, unknown>; squad: SquadBlock } | null {
  const creature = (
    (tile as { hexobject?: unknown }).hexobject as { creature?: Record<string, unknown> } | null
  )?.creature;
  const squad = creature?.squad as SquadBlock | undefined;
  return creature && squad && Array.isArray(squad.members) ? { creature, squad } : null;
}

function withoutLootTable<T extends object>(tile: T): T {
  const construction = (
    (tile as { hexobject?: unknown }).hexobject as { construction?: Record<string, unknown> } | null
  )?.construction;
  if (!construction || !('lootTableId' in construction)) return tile;
  const copy = structuredClone(tile);
  const hidden = (copy as { hexobject: { construction: Record<string, unknown> } }).hexobject;
  delete hidden.construction.lootTableId;
  return copy;
}

function withoutContainer<T extends object>(tile: T): T {
  const object = (tile as { hexobject?: unknown }).hexobject as Record<string, unknown> | null;
  if (!object || !('container' in object)) return tile;
  const copy = structuredClone(tile);
  delete (copy as { hexobject: Record<string, unknown> }).hexobject.container;
  return copy;
}

function withoutHiddenObject<T extends object>(tile: T): T {
  if (!('hiddenObject' in tile)) return tile;
  const copy = { ...tile };
  const visible = copy as { hiddenObject?: unknown; hexobject?: { collision?: EHexCollision } };
  delete visible.hiddenObject;
  return visible.hexobject?.collision === EHexCollision.SOLID
    ? copy
    : { ...copy, movementBlocked: true };
}

export function projectTileForClient<T extends object>(tile: T): T {
  const clean = withoutHiddenObject(withoutContainer(withoutLootTable(tile)));
  const found = squadOf(clean);
  if (!found) return clean;
  const copy = structuredClone(clean);
  const { creature, squad } = squadOf(copy)!;
  const range = typeof creature.visionRange === 'number' ? creature.visionRange : undefined;
  creature.visionRange = squadWatchRadius(squad, range);
  if (creature.scouted !== true && squad.members.length > 1) {
    const leader = squad.members[0];
    squad.members = squad.members.map(() => leader);
  }
  return copy;
}

export function projectDiffsForClient(diffs: readonly TileDiff[]): TileDiff[] {
  return diffs.map((diff) => ({ ...diff, tile: projectTileForClient(diff.tile) }));
}

export function cosmeticSeedFor(serverSeed: string): string {
  return sha256Hex(`cosmetic:${serverSeed}`);
}

function projectDescriptorForClient(descriptor: unknown): unknown {
  if (!descriptor || typeof descriptor !== 'object' || !('seed' in descriptor)) return descriptor;
  const { seed } = descriptor;
  const projected =
    typeof seed === 'string' ? { ...descriptor, seed: cosmeticSeedFor(seed) } : descriptor;
  const params = 'params' in projected ? projected.params : null;
  if (!params || typeof params !== 'object' || !('delveRoster' in params)) return projected;
  return {
    ...projected,
    params: Object.fromEntries(Object.entries(params).filter(([key]) => key !== 'delveRoster')),
  };
}

export function projectWorldForClient(world: SerializedWorld): SerializedWorld {
  const projected = {
    ...world,
    worldSeed: cosmeticSeedFor(world.worldSeed),
    descriptor: projectDescriptorForClient(world.descriptor),
    map: { ...world.map, tiles: world.map.tiles.map(projectTileForClient) },
    battle: null,
  };
  delete projected.boardGeneration;
  delete projected.entryPuzzle;
  return projected;
}
