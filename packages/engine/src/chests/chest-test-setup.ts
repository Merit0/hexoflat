import { emptyProgressState } from '../aggregates/progress-state';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { emptyInventoryState } from '../inventory/inventory-state';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type { HexTileModel } from '../map/models/hex-tile-model';
import { type THexobjectKey } from '../registry/hexobjects-registry';
import { coordinateKey, getHexNeighbors } from '../utils/hex-utils';
import { serializeWorld, type ServerWorld, type WorldRun } from '../world';

import { fixtureTokenId } from '../boards/token-ids-test-setup';
import { putTestToken } from '../world/game-boards-test-setup';
import { tokenIdOn } from '../world/token-commands';

export const HERO = 'hero-1';

export function tileOf(world: ServerWorld, at: IHexCoordinates): HexTileModel {
  const tile = world.map.cells.find((t) => coordinateKey(t.coordinates) === coordinateKey(at));
  if (!tile) throw new Error(`no tile at ${coordinateKey(at)}`);
  return tile;
}

export function runOf(world: ServerWorld, overrides: Partial<WorldRun> = {}): WorldRun {
  return {
    world,
    progress: emptyProgressState(HERO),
    inventory: emptyInventoryState(HERO),
    heroId: HERO,
    now: 1_000,
    ...overrides,
  };
}

export function snapshotOf(world: ServerWorld): string {
  const json = serializeWorld(world);
  return JSON.stringify({
    ...json,
    map: { ...json.map, tiles: json.map.tiles.map((tile) => ({ ...tile, imagePath: '' })) },
  });
}

export function putObject(
  world: ServerWorld,
  at: IHexCoordinates,
  key: THexobjectKey,
  overrides?: Record<string, unknown>,
): HexTileModel {
  const tile = tileOf(world, at);
  putTestToken(world.map, tile, HexObjectFactory.create(fixtureTokenId(key, at), key, overrides));
  tile.isRevealed = true;
  return tile;
}

export function freeNeighbour(world: ServerWorld, around: IHexCoordinates, skip = 0) {
  const spots = getHexNeighbors(around).filter((coord) => {
    const tile = world.map.cells.find((t) => coordinateKey(t.coordinates) === coordinateKey(coord));
    return !!tile && tokenIdOn(world.map, tile) === null && tile.terrain === 'ground';
  });
  const spot = spots[skip];
  if (!spot) throw new Error('no free neighbour');
  return spot;
}
