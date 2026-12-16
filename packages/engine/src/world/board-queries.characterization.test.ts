import { describe, expect, it } from 'vitest';
import { emptyProgressState } from '../aggregates/progress-state';
import { EHexActionType } from '../enums/hex-action-type';
import { planBoardCrossing } from '../hero-movement/board-crossing';
import { findShortestPath } from '../hero-movement/pathfinding-service';
import { getReachableTileDistances } from '../hero-movement/reachable-range-service';
import { grantToDraft } from '../inventory/apply-stock';
import { emptyInventoryState, type InventoryState } from '../inventory/inventory-state';
import { freeCellNear } from '../boards/board-queries';
import { NO_GEAR } from '../map/hero-fog-test-setup';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { objectActionDestination } from '../map/object-transition';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import type { LocationKey } from '../registry/location-key';
import { getHexNeighbors } from '../utils/hex-utils';
import { deriveStream } from '../utils/random-seeded';
import { enterPortalWorld, openPortalWorld } from './portal-world';
import { respawnWorld } from './respawn-world';
import { type ServerWorld } from './server-world';
import { STATIC_BOARDS } from './static-board-test-setup';
import { travelWorld } from './travel';
import type { TravelOutcome, TravelRun } from './travel-types';
import { findArrivalHex, findEntryHex } from './hero-placement';
import { testGame } from './game-boards-test-setup';
import { tokenIdOn, tokenOn } from './token-commands';
import { createServerWorld, teleportHero } from './hero-presence-test-setup';

const HERO = 'hero-1';

const cellOf = (at: IHexCoordinates | null | undefined): string =>
  at ? `${at.columnIndex}:${at.rowIndex}` : '-';

function freshWorld(key: LocationKey, mapId = `${key}-map`): ServerWorld {
  return createServerWorld(key, mapId, 'seed', HERO, NO_GEAR, testGame());
}

function withScroll(): InventoryState {
  const draft = { current: emptyInventoryState(HERO), events: [] as never[] };
  grantToDraft(draft, HEXOBJECT_KEYS.RETURN_SCROLL, 2, 'dev');
  return draft.current;
}

function runFrom(world: ServerWorld, stored: ServerWorld[] = []): TravelRun {
  const progress = emptyProgressState(HERO);
  progress.knowledge.skills = { a_crest: 1, a_teleport: 6 };
  progress.presence = {
    locationKey: world.locationKey,
    mapId: world.mapId,
    coordinates: { ...world.heroCoordinates! },
  };
  return {
    world,
    progress,
    inventory: withScroll(),
    heroId: HERO,
    now: 1_000,
    loadStored: (key) => stored.find((held) => held.locationKey === key) ?? null,
    loadById: (id) => stored.find((held) => held.mapId === id) ?? null,
    create: (key) => freshWorld(key, `fresh-${key}`),
    game: testGame(),
  };
}

function arrivalOf(outcome: TravelOutcome): string {
  return outcome.ok
    ? `${outcome.destination.locationKey}@${cellOf(outcome.destination.heroCoordinates)}`
    : `refused ${outcome.code}`;
}

function gateTiles(world: ServerWorld) {
  return world.map.tiles.filter((tile) =>
    Object.values(EHexActionType).some((action) =>
      objectActionDestination(tokenOn(world.map, tile), action),
    ),
  );
}

function revealedCopy(key: LocationKey): ServerWorld {
  const world = freshWorld(key);
  for (const tile of world.map.tiles) tile.isRevealed = true;
  return world;
}

function scriptedPaths(key: LocationKey): string[] {
  const world = revealedCopy(key);
  const start = world.heroCoordinates!;
  return world.map.tiles
    .filter((_, index) => index % 7 === 0)
    .map((tile) => {
      const path = findShortestPath(world.map, start, tile.coordinates);
      return `${cellOf(tile.coordinates)} ${path ? path.map(cellOf).join('>') : 'null'}`;
    });
}

function foggedReach(key: LocationKey): string {
  const world = freshWorld(key);
  return [...getReachableTileDistances(world.map, world.heroCoordinates!, 6)]
    .map(([at, distance]) => `${at}=${distance}`)
    .sort()
    .join(' ');
}

function freeNear(key: LocationKey): string[] {
  const { map } = freshWorld(key);
  return map.tiles.map(
    (tile) =>
      `${cellOf(tile.coordinates)} ${cellOf(freeCellNear(map, tile.coordinates))} ${cellOf(
        freeCellNear(
          map,
          tile.coordinates,
          deriveStream('seed', `near:${cellOf(tile.coordinates)}`),
        ),
      )}`,
  );
}

function gateArrivals(key: LocationKey): string[] {
  return gateTiles(freshWorld(key)).map((gate) => {
    const world = freshWorld(key);
    const stand = freeCellNear(world.map, gate.coordinates);
    teleportHero(world, stand ? { ...stand } : null);
    for (const tile of world.map.tiles)
      if (cellOf(tile.coordinates) === cellOf(gate.coordinates)) tile.isRevealed = true;
    const outcome = travelWorld(runFrom(world), { kind: 'gate', coordinates: gate.coordinates });
    return `${tokenOn(world.map, gate)!.hexobjectKey}@${cellOf(gate.coordinates)} -> ${arrivalOf(outcome)}`;
  });
}

function entryHexes(key: LocationKey): string[] {
  const { map } = freshWorld(key);
  return [undefined, ...STATIC_BOARDS].map(
    (from) =>
      `${from ?? 'none'} ${cellOf(findEntryHex(map, key, deriveStream('seed', `entry:${from}`), from))}`,
  );
}

function edgeCrossings(key: LocationKey): string[] {
  const exits = freshWorld(key).map.tiles.filter((tile) => tile.exit);
  return exits.map((exit) => {
    const world = freshWorld(key);
    teleportHero(world, { ...exit.coordinates });
    const plan = planBoardCrossing(world.map, exit.coordinates, key, { combatActive: false });
    const resting = plan.ok ? cellOf(plan.crossing.restingSpot) : plan.reason;
    const arrival = findArrivalHex(world.map, exit.exit!, deriveStream('seed', 'arrival'));
    const outcome = travelWorld(runFrom(world), { kind: 'exit' });
    return `${exit.exit}@${cellOf(exit.coordinates)} rest ${resting} side ${cellOf(arrival)} -> ${arrivalOf(outcome)}`;
  });
}

function portalRoundTrip(key: LocationKey): string {
  const world = freshWorld(key);
  const target = getHexNeighbors(world.heroCoordinates!).find((at) => {
    const tile = world.map.tiles.find((one) => cellOf(one.coordinates) === cellOf(at));
    return !!tile && tile.terrain === 'ground' && !tile.exit && tokenIdOn(world.map, tile) === null;
  });
  const opened = openPortalWorld(runFrom(world), target!);
  if (!opened.ok) return `open refused ${opened.code}`;
  const camp = freshWorld('camping', 'camp-map');
  const there = enterPortalWorld({ ...runFrom(opened.world, [camp]), ...opened });
  if (!there.ok) return `enter refused ${there.code}`;
  const back = enterPortalWorld({
    ...runFrom(there.destination, [opened.world, there.destination]),
    progress: there.progress,
    inventory: there.inventory,
    world: there.destination,
  });
  return `${arrivalOf(there)} back ${arrivalOf(back)}`;
}

function respawnArrival(key: LocationKey): string {
  return arrivalOf(respawnWorld(runFrom(freshWorld(key))));
}

describe('BOARD-QUERIES:characterization movement and arrival on static boards', () => {
  it.skip.each(STATIC_BOARDS)('%s: entry, paths, reach and free cells', (key) => {
    expect({
      entry: cellOf(freshWorld(key).heroCoordinates),
      paths: scriptedPaths(key),
      reach: foggedReach(key),
      freeNear: freeNear(key),
    }).toMatchSnapshot();
  });

  it.skip.each(STATIC_BOARDS)('%s: gates, entries, edge crossings, portal and respawn', (key) => {
    expect({
      gates: gateArrivals(key),
      entries: entryHexes(key),
      edges: edgeCrossings(key),
      portal: portalRoundTrip(key),
      respawn: respawnArrival(key),
    }).toMatchSnapshot();
  });
});
