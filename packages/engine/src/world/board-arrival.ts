import type { Presence } from '../aggregates/progress-state';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type HexMapModel from '../map/models/hex-map-model';
import { heroCellOf, type HeroBoard } from './hero-presence';

export type ArrivalStep = 'BOARD_ENTRY' | 'TRAVEL' | 'PRESENCE';

interface BoardRef {
  locationKey: Presence['locationKey'];
  map: Pick<HexMapModel, 'id'>;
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
  if (!hex) throw new NoArrivalError(step, board.locationKey, board.map.id);
  return hex;
}

export function presenceOn(world: BoardRef & HeroBoard): Presence {
  return {
    locationKey: world.locationKey,
    mapId: world.map.id,
    coordinates: { ...requireArrival(heroCellOf(world), 'PRESENCE', world) },
  };
}
