import { boardByIdOf, closeHeroPortal } from '../hero-portal/close-hero-portal';
import { leadsToCamp } from '../hero-portal/state';
import type { ProgressState } from '../aggregates/progress-state';
import type { DomainEvent } from '../commands/types';
import { discardClosedDelveKeys } from '../delves/delve-keys';
import { releasedLevels } from '../delves/delve-record';
import type { InventoryState } from '../inventory/inventory-state';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type { BoardKind } from '../registry/board-kind';
import { MapRegistry, type LocationKey } from '../registry/world-map-registry';
import { assertNever } from '../utils/assert-never';
import { deriveStream } from '../utils/random-seeded';
import { presenceOn } from './board-arrival';
import { fogRevealedSince } from './fog-events';
import { explorerOf } from './game-boards';
import { moveHero } from './hero-presence';
import { closedVisitBoards } from './journey';
import type { WorldEffect } from './server-ports';
import type { ServerWorld } from './server-world';
import type { TravelArrival, TravelRefusal, TravelRun, TravelVia } from './travel-types';

interface BoardChange {
  readonly to: LocationKey;
  readonly destination: ServerWorld;
  readonly arrival: IHexCoordinates;
  readonly leftAt: IHexCoordinates;
  readonly via: TravelVia['kind'] | 'portal';
  readonly portalId?: string;
  readonly progress: ProgressState;
  readonly inventory: InventoryState;
  readonly events: DomainEvent[];
  readonly effects: WorldEffect[];
}

export function refuse(
  code: string,
  events: DomainEvent[] = [],
  effects: WorldEffect[] = [],
): TravelRefusal {
  return { ok: false, code, events, effects };
}

export function arrivalStream({ worldSeed }: ServerWorld, { steps }: ProgressState) {
  return deriveStream(worldSeed, `arrive:${steps}`);
}

function countsAsTrip(kind: BoardKind): boolean {
  switch (kind) {
    case 'DUNGEON':
      return true;
    case 'STATIC':
      return false;
    default:
      return assertNever(kind);
  }
}

export function changeBoard(
  run: TravelRun,
  {
    to,
    destination,
    arrival,
    leftAt,
    via,
    portalId,
    progress,
    inventory,
    events,
    effects,
  }: BoardChange,
): TravelArrival {
  const { world: departed, heroId } = run;
  const { heroPortal } = progress;
  if (heroPortal && !leadsToCamp(heroPortal, portalId, destination.map.id))
    closeHeroPortal(boardByIdOf(run), progress, events);
  departed.returnHex = { ...leftAt };
  const { revealCount } = explorerOf(destination.map);
  moveHero(destination, { id: heroId, sight: inventory }, arrival);
  const fog = fogRevealedSince(destination, revealCount);

  if (departed.locationKey !== to && countsAsTrip(MapRegistry.get(to).boardKind))
    progress.trips += 1;
  progress.presence = { ...presenceOn(destination), locationKey: to };
  events.push({
    type: 'WORLD_TRAVELLED',
    payload: { heroId, from: departed.locationKey, to, via },
  });
  events.push(...fog);
  const removed = closedVisitBoards(releasedLevels(events), departed, progress);
  return {
    ok: true,
    departed,
    destination,
    removed,
    progress,
    inventory: discardClosedDelveKeys(inventory, removed, events),
    events,
    effects,
  };
}
