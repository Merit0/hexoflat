import { hashStaticDrawing } from '../boards/drawing-hash';
import { isTerrainPassable } from '../boards/terrain';
import { revealHeroSight, type HeroSight } from '../map/hero-fog';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type HexMapModel from '../map/models/hex-map-model';
import { MapRegistry } from '../registry/world-map-registry';
import { coordinateKey } from '../utils/hex-utils';
import { buildServerWorld, type ServerWorld } from './server-world';

export function hasOutdatedDrawing(
  world: Pick<ServerWorld, 'locationKey' | 'descriptor'>,
): boolean {
  const { descriptor } = world;
  if (descriptor?.kind !== 'STATIC' || descriptor.drawingHash === undefined) return false;
  const drawing = MapRegistry.get(world.locationKey).staticDrawing;
  return !!drawing && hashStaticDrawing(drawing) !== descriptor.drawingHash;
}

function isOpenGround(map: HexMapModel, at: IHexCoordinates): boolean {
  const tile = map.tiles.find(
    (candidate) => coordinateKey(candidate.coordinates) === coordinateKey(at),
  );
  return (
    !!tile &&
    !tile.exit &&
    !tile.movementBlocked &&
    !tile.hexobject &&
    isTerrainPassable(tile.terrain)
  );
}

export function rebuildOutdatedDrawing(
  world: ServerWorld,
  heroId: string,
  sight: HeroSight,
): ServerWorld | null {
  if (world.battle || world.engagement || !hasOutdatedDrawing(world)) return null;
  const { locationKey, mapId, worldSeed, heroCoordinates } = world;
  const definition = MapRegistry.get(locationKey);
  const fresh = buildServerWorld(
    { locationKey, mapId, worldSeed, recipe: definition.recipe, heroId, sight },
    definition.create({ seed: worldSeed }),
  );
  if (!heroCoordinates || !isOpenGround(fresh.map, heroCoordinates)) return fresh;
  revealHeroSight(fresh.map, heroCoordinates, sight);
  return { ...fresh, heroCoordinates: { ...heroCoordinates } };
}
