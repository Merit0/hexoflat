import type { ProgressState } from '../aggregates/progress-state';
import type { DelveAccessConfig } from '../delves/delve-access';
import type { DomainEvent } from '../commands/types';
import type { InventoryState } from '../inventory/inventory-state';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type { ServerWorld } from './server-world';
import type { WorldEffect } from './server-ports';
import type { WorldFinders } from './world-leave';
import type { WorldRun } from './world-commands';

export type TravelVia = { kind: 'exit' } | { kind: 'gate'; coordinates: IHexCoordinates };

export interface TravelRun extends WorldRun, WorldFinders {
  delveAccess?: DelveAccessConfig;
}

export interface TravelArrival {
  ok: true;
  departed: ServerWorld;
  destination: ServerWorld;
  removed: string[];
  touched: ServerWorld[];
  progress: ProgressState;
  inventory: InventoryState;
  events: DomainEvent[];
  effects: WorldEffect[];
}

export type TravelOutcome =
  TravelArrival | { ok: false; code: string; events: DomainEvent[]; effects: WorldEffect[] };
