import { hashStaticDrawing } from '../boards/drawing-hash';
import { canEnter, cellAt, cellIndexOf, HERO_ARRIVAL } from '../boards/board-queries';
import { revealHeroSight, type HeroSight } from '../map/hero-fog';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type HexMapModel from '../map/models/hex-map-model';
import { MapRegistry } from '../registry/world-map-registry';
import type { ServerWorld } from './server-world';
import { openBoard } from './open-board';
import type { GameBoards } from './game-boards';
import { returnHexOf } from './hero-presence';
import { boardCellsWithTokens, tokenIdOn } from './token-commands';

export function hasOutdatedDrawing(
  world: Pick<ServerWorld, 'locationKey' | 'descriptor'>,
): boolean {
  const { descriptor } = world;
  if (descriptor?.kind !== 'STATIC' || descriptor.drawingHash === undefined) return false;
  const drawing = MapRegistry.get(world.locationKey).staticDrawing;
  return !!drawing && hashStaticDrawing(drawing) !== descriptor.drawingHash;
}

function isOpenGround(map: HexMapModel, at: IHexCoordinates): boolean {
  const tile = cellAt(cellIndexOf(map), at);
  return (
    canEnter(tile, HERO_ARRIVAL, boardCellsWithTokens(map)) &&
    !tile.exit &&
    tokenIdOn(map, tile) === null
  );
}

export function rebuildOutdatedDrawing(
  world: ServerWorld,
  heroId: string,
  sight: HeroSight,
  game: GameBoards,
): ServerWorld | null {
  if (world.battle || world.engagement || !hasOutdatedDrawing(world)) return null;
  const { locationKey, mapId, worldSeed } = world;
  const heroCoordinates = returnHexOf(world);
  const fresh = openBoard(
    { kind: 'STATIC', locationKey, mapId, worldSeed },
    { heroId, sight, game },
  );
  const kept = heroCoordinates && isOpenGround(fresh.map, heroCoordinates);
  if (kept) revealHeroSight(fresh.map, heroCoordinates, sight);
  if (kept) fresh.heroCoordinates = { ...heroCoordinates };
  return fresh;
}
