import type { THexobject } from '../abstraction/hexobject-abstraction';
import type { ProgressState } from '../aggregates/progress-state';
import type { DelveAccessConfig } from '../delves/delve-access';
import type { DomainEvent } from '../commands/types';
import type { InventoryState } from '../inventory/inventory-state';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type { HexTileModel } from '../map/models/hex-tile-model';
import type { ServerWorld } from './server-world';
import type { WorldEffect } from './server-ports';
import type { WorldFinders } from './world-finders';
import type { WorldRun } from './world-commands';

export type TravelVia = { kind: 'exit' } | { kind: 'gate'; coordinates: IHexCoordinates };

export interface GateTarget {
  readonly token: THexobject;
  readonly cell: HexTileModel;
}

export interface TravelRun extends WorldRun, WorldFinders {
  delveAccess?: DelveAccessConfig;
}

export interface TravelArrival {
  ok: true;
  departed: ServerWorld;
  destination: ServerWorld;
  removed: string[];
  progress: ProgressState;
  inventory: InventoryState;
  events: DomainEvent[];
  effects: WorldEffect[];
}

export interface TravelRefusal {
  ok: false;
  code: string;
  events: DomainEvent[];
  effects: WorldEffect[];
}

export type TravelOutcome = TravelArrival | TravelRefusal;
