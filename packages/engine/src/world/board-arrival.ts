import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { tokenOn } from './token-commands';
import type { Presence } from '../aggregates/progress-state';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { heroCellOf, type HeroBoard } from './hero-presence';
import { GameBoards } from './game-boards';

export type ArrivalStep =
  'BOARD_ENTRY' | 'TRAVEL' | 'PORTAL' | 'RESPAWN' | 'LOST_LEVEL' | 'PRESENCE';

interface BoardRef {
  locationKey: Presence['locationKey'];
  mapId: string;
}

export class NoArrivalError extends Error {
  override readonly name = 'NoArrivalError';
  readonly code = 'NO_ARRIVAL';

  constructor(
    readonly step: ArrivalStep,
    readonly locationKey: Presence['locationKey'],
    readonly mapId: string,
  ) {
    super(`NO_ARRIVAL: ${step} found no hero cell on ${locationKey} (${mapId})`);
  }
}

export function requireArrival(
  hex: IHexCoordinates | null | undefined,
  step: ArrivalStep,
  board: BoardRef,
): IHexCoordinates {
  if (!hex) throw new NoArrivalError(step, board.locationKey, board.mapId);
  return hex;
}

export function presenceOn(
  world: BoardRef & HeroBoard & { battle?: { boardId: string } | null },
): Presence {
  if (world.battle) {
    const { boardId: mapId } = world.battle;
    const map = GameBoards.ofBoard(world.map).boardOf(mapId);
    const coordinates =
      map &&
      (heroCellOf({ mapId, map, heroCoordinates: null }) ??
        map.tiles.find((tile) => tokenOn(map, tile)?.hexobjectKey === HEXOBJECT_KEYS.HERO)
          ?.coordinates);
    if (coordinates) return { locationKey: world.locationKey, mapId, coordinates };
  }
  return {
    locationKey: world.locationKey,
    mapId: world.mapId,
    coordinates: { ...requireArrival(heroCellOf(world), 'PRESENCE', world) },
  };
}
