import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import { CAMP_LOCATION } from '@hexoflat/engine/registry/location-key';
import type { BoardDescriptor } from '@hexoflat/engine/boards/board-descriptors';
import type { LocationKey } from '@hexoflat/engine/registry/world-map-registry';
import type { BoardSnapshot } from '@/services/world/board-snapshot';
import type { ClientEngagement } from '@hexoflat/engine/squads/engagement';
import { reseedWorld } from '@/services/rng/world-rng';

export type MapSwap =
  | { kind: 'served'; served: BoardSnapshot }
  | { kind: 'missing'; locationKey: LocationKey; unsupportedSave?: boolean }
  | { kind: 'refetched'; served: BoardSnapshot }
  | { kind: 'updated'; served: BoardSnapshot }
  | { kind: 'cleared' };

type SwapKind = MapSwap['kind'];

export type WorldLoadError = 'unavailable' | 'unsupported-save';

interface ActiveMapFields {
  map: unknown;
  snapshot: BoardSnapshot | null;
  descriptor: BoardDescriptor | null;
  currentMapId: string | null;
  currentLocationKey: LocationKey;
  worldLoadError: WorldLoadError | null;
}

export interface MapSwapHost extends ActiveMapFields {
  stopWorldLoop(): void;
  cacheServedWorld(): void;
  markAllTilesDirty(): void;
}

export interface MapSwapDeps {
  hero: {
    heroCoordinates: IHexCoordinates | null;
    setLocation(locationKey: LocationKey, mapId: string): void;
  };
  restoreBattle(engagement: ClientEngagement | null): void;
}

let generation = 0;
let awaited = 0;

export interface MapSwapTicket {
  latest(): boolean;
  settle(): void;
}

export function claimMapSwap(): MapSwapTicket {
  generation += 1;
  const mine = generation;
  awaited = mine;
  return {
    latest: () => mine === generation,
    settle: () => {
      if (awaited === mine) awaited = 0;
    },
  };
}

export function observeMapSwaps(): () => boolean {
  const seen = generation;
  return () => seen === generation && awaited === 0;
}

const CLEARED: ActiveMapFields = {
  map: null,
  snapshot: null,
  descriptor: null,
  currentMapId: null,
  currentLocationKey: CAMP_LOCATION,
  worldLoadError: null,
};

function nextFields(host: ActiveMapFields, swap: MapSwap): ActiveMapFields {
  switch (swap.kind) {
    case 'served':
      return {
        map: null,
        snapshot: swap.served,
        descriptor: swap.served.descriptor,
        currentMapId: swap.served.boardId,
        currentLocationKey: swap.served.locationKey,
        worldLoadError: null,
      };
    case 'missing':
      return {
        ...CLEARED,
        currentLocationKey: swap.locationKey,
        worldLoadError: swap.unsupportedSave ? 'unsupported-save' : 'unavailable',
      };
    case 'refetched':
    case 'updated':
      return { ...host, snapshot: swap.served };
    case 'cleared':
      return CLEARED;
  }
}

function assignActiveMap(host: ActiveMapFields, next: ActiveMapFields): void {
  host.map = next.map;
  host.snapshot = next.snapshot;
  host.descriptor = next.descriptor;
  host.currentMapId = next.currentMapId;
  host.currentLocationKey = next.currentLocationKey;
  host.worldLoadError = next.worldLoadError;
}

interface SwapStage {
  kinds: readonly SwapKind[];
  run(host: MapSwapHost, swap: MapSwap, deps: MapSwapDeps): void;
}

function stage<K extends SwapKind>(
  kinds: readonly K[],
  run: (host: MapSwapHost, swap: Extract<MapSwap, { kind: K }>, deps: MapSwapDeps) => void,
): SwapStage {
  return { kinds, run };
}

const SWAP_STAGES: readonly SwapStage[] = [
  stage(['served', 'missing', 'cleared'], (host) => host.stopWorldLoop()),
  stage(['served', 'missing', 'refetched', 'updated', 'cleared'], (host, swap) =>
    assignActiveMap(host, nextFields(host, swap)),
  ),
  stage(['served', 'refetched', 'updated'], (_host, swap, deps) => {
    const at = swap.served.heroCoordinates;
    deps.hero.heroCoordinates = at && { ...at };
  }),
  stage(['cleared'], (_host, _swap, deps) => {
    deps.hero.heroCoordinates = null;
  }),
  stage(['served'], (_host, swap) => reseedWorld(swap.served.worldSeed)),
  stage(['served'], (_host, swap, deps) => {
    const engagement = swap.served.engagement;
    deps.restoreBattle(
      engagement && {
        ...engagement,
        heroIds: [...engagement.heroIds],
        startItems: Object.fromEntries(
          Object.entries(engagement.startItems).map(([id, items]) => [id, [...items]]),
        ),
      },
    );
  }),
  stage(['served', 'refetched'], (host) => host.markAllTilesDirty()),
  stage(['served'], (host, _swap, deps) => {
    if (host.currentMapId) deps.hero.setLocation(host.currentLocationKey, host.currentMapId);
  }),
  stage(['served', 'refetched', 'updated'], (host) => host.cacheServedWorld()),
];

export function swapActiveMap(host: MapSwapHost, swap: MapSwap, deps: MapSwapDeps): void {
  if (swap.kind !== 'updated') {
    generation += 1;
    awaited = 0;
  }
  for (const step of SWAP_STAGES) {
    if (step.kinds.includes(swap.kind)) step.run(host, swap, deps);
  }
}
