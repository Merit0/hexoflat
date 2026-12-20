import { projectWorldSnapshot } from '@hexoflat/engine/world/client-projection';
import { tokenIdOn } from '@hexoflat/engine/world/token-commands';
import { parseBoardSnapshot, reachTreeOf } from '@/services/world/board-snapshot';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { EHexActionType } from '@hexoflat/engine/enums/hex-action-type';
import { HexObjectFactory } from '@hexoflat/engine/factory/hex-object-factory';
import { emptyInventoryState } from '@hexoflat/engine/inventory/inventory-state';
import { emptyProgressState } from '@hexoflat/engine/aggregates/progress-state';
import { HEXOBJECT_KEYS } from '@hexoflat/engine/registry/hexobjects-registry';
import {
  axialToOffset,
  coordinateKey,
  getHexNeighbors,
  offsetToAxial,
  type Axial,
} from '@hexoflat/engine/utils/hex-utils';
import { actWorld, type WorldRun } from '@hexoflat/engine/world/world-commands';
import {
  deserializeWorld,
  serializeWorld,
  type ServerWorld,
} from '@hexoflat/engine/world/server-world';
import { createServerWorld } from '@hexoflat/engine/world/hero-presence-test-setup';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import type { WorldCommandResult } from '@/services/inventory/inventory-sync';
import { finishLootFlights, lootFlightRequest } from '@/services/loot/loot-flight-state';
import { applyWorldResultAction, type ServerWorldHost } from './server-world-actions';
import { NO_GEAR } from '@hexoflat/engine/map/hero-fog-test-setup';
import { fixtureTokenId } from '@hexoflat/engine/boards/token-ids-test-setup';
import { putTestToken, testGame } from '@hexoflat/engine/world/game-boards-test-setup';

const HERO_ID = 'hero-1';

function sceneWorld(): ServerWorld {
  return createServerWorld('camping', 'map-client', 'client-seed', HERO_ID, NO_GEAR, testGame());
}

function tileAt(world: ServerWorld, at: IHexCoordinates) {
  const tile = world.map.tiles.find((t) => coordinateKey(t.coordinates) === coordinateKey(at));
  if (!tile) throw new Error('no tile');
  return tile;
}

function freeAround(world: ServerWorld, at: IHexCoordinates): IHexCoordinates {
  const spot = getHexNeighbors(at).find((coord) => {
    const tile = world.map.tiles.find((t) => coordinateKey(t.coordinates) === coordinateKey(coord));
    return !!tile && !tokenIdOn(world.map, tile) && tile.terrain === 'ground';
  });
  if (!spot) throw new Error('no free neighbour');
  return spot;
}

function copyOf(world: ServerWorld): ServerWorld {
  return deserializeWorld(JSON.parse(JSON.stringify(serializeWorld(world))), 0, testGame());
}

function runOn(world: ServerWorld): WorldRun {
  return {
    world,
    progress: emptyProgressState(HERO_ID),
    inventory: emptyInventoryState(HERO_ID),
    heroId: HERO_ID,
    now: 1_000,
  };
}

function resultOf(outcome: ReturnType<typeof actWorld>): WorldCommandResult {
  if (!outcome.ok) throw new Error(outcome.code);
  return {
    ok: true,
    reach: reachTreeOf([]),
    revealed: [],
    hero: {
      locationKey: outcome.world.locationKey,
      mapId: outcome.world.mapId,
      coordinates: outcome.world.heroCoordinates,
    },
    events: outcome.events,
    effects: outcome.effects,
    engagement: null,
    steps: [],
    serverNowMs: null,
  };
}

function bareResult(
  events: WorldCommandResult['events'],
  extra: Partial<WorldCommandResult> = {},
): WorldCommandResult {
  return {
    ok: true,
    reach: reachTreeOf([]),
    revealed: [],
    hero: null,
    events,
    effects: [],
    engagement: null,
    steps: [],
    serverNowMs: null,
    ...extra,
  };
}

function hostOf(world: ServerWorld) {
  const map = world.map;
  const markTilesDirty = vi.fn();
  const refetchWorld = vi.fn(async () => {});
  const swapMap = vi.fn<ServerWorldHost['swapMap']>();
  const host: ServerWorldHost = {
    map,
    currentMapId: 'map-client',
    currentLocationKey: 'camping',
    getTileAt: (at) =>
      map.tiles.find((t) => coordinateKey(t.coordinates) === coordinateKey(at)) ?? null,
    markTilesDirty,
    snapshot: parseBoardSnapshot(projectWorldSnapshot(serializeWorld(world), 'PLAYER', [])),
    swapMap,
    refetchWorld,
  };
  return { host, markTilesDirty, refetchWorld, swapMap };
}

function heroAt(coordinates: IHexCoordinates) {
  return { heroCoordinates: { ...coordinates }, hero: { name: 'Test' } };
}

function action(at: IHexCoordinates, actionType: EHexActionType) {
  return {
    heroId: HERO_ID,
    coordinates: at,
    actionType,
    toolKey: HEXOBJECT_KEYS.HAND,
    now: 1_000,
  };
}

function chestScene() {
  const server = sceneWorld();
  const entry = { ...server.heroCoordinates! };
  const chest = freeAround(server, entry);
  putTestToken(
    server.map,
    tileAt(server, chest),
    HexObjectFactory.create(fixtureTokenId(HEXOBJECT_KEYS.CHEST, chest), HEXOBJECT_KEYS.CHEST),
  );
  tileAt(server, chest).isRevealed = true;
  return { server, client: copyOf(server), entry, chest };
}

beforeEach(() => {
  setActivePinia(createPinia());
  finishLootFlights();
});

describe('a chest answer reaches the client state', () => {
  it('REQ-LOOT-114 uses the response position when a chest opens', () => {
    const { server, client, entry, chest } = chestScene();
    const result = resultOf(actWorld(runOn(server), action(chest, EHexActionType.OPEN)));
    const { host, swapMap } = hostOf(client);

    applyWorldResultAction(host, heroAt(entry), result);

    expect(swapMap.mock.calls[0]?.[0]).toMatchObject({
      kind: 'updated',
      served: { heroCoordinates: chest },
    });
  });

  it('queues a flight that fits the 800 ms budget', () => {
    const { server, client, entry, chest } = chestScene();
    const result = resultOf(actWorld(runOn(server), action(chest, EHexActionType.OPEN)));
    applyWorldResultAction(hostOf(client).host, heroAt(entry), result);
    expect(lootFlightRequest.value).not.toBeNull();
    expect(lootFlightRequest.value!.totalMs).toBeLessThanOrEqual(800);
  });

  it('the bag-only variant moves the hero and flies to the hero, with no tile changes', () => {
    const { client, entry, chest } = chestScene();
    const hero = heroAt(entry);
    const result = bareResult(
      [
        {
          type: 'CONTAINER_OPENED',
          payload: {
            actorId: HERO_ID,
            containerId: 'chest',
            kind: 'chest',
            hex: offsetToAxial(chest),
            from: offsetToAxial(entry),
            nothing: false,
            placed: [],
            toBag: [{ itemKey: 'coins', amount: 3 }],
          },
        },
      ],
      { hero: { locationKey: 'camping', mapId: 'map-client', coordinates: chest } },
    );

    const { host, swapMap } = hostOf(client);
    applyWorldResultAction(host, hero, result);

    expect(swapMap.mock.calls[0]?.[0]).toMatchObject({ served: { heroCoordinates: chest } });
    expect(lootFlightRequest.value!.flights.every((flight) => flight.to === null)).toBe(true);
  });

  it('REQ-LOOT-114 an answer with both placed and toBag flies the placed items and the items going to the bag', () => {
    const { server, client, entry, chest } = chestScene();
    const result = resultOf(actWorld(runOn(server), action(chest, EHexActionType.OPEN)));
    const opened = result.events.find((event) => event.type === 'CONTAINER_OPENED')!;
    const raw = opened.payload as {
      placed: { hex: Axial; itemKey: string }[];
      toBag: { itemKey: string; amount: number }[];
    };
    raw.toBag = [{ itemKey: 'return-scroll', amount: 1 }];
    const payload = {
      placed: raw.placed.map((item) => ({
        coordinates: axialToOffset(item.hex),
        itemKey: item.itemKey,
      })),
    };
    const hero = heroAt(entry);

    applyWorldResultAction(hostOf(client).host, hero, result);

    const flights = lootFlightRequest.value!.flights;
    expect(flights.filter((flight) => flight.to !== null)).toHaveLength(payload.placed.length);
    expect(flights.filter((flight) => flight.to === null)).toHaveLength(1);
  });

  it('a replayed answer refetches the world exactly once and applies nothing else', () => {
    const { client, entry, chest } = chestScene();
    const { host, refetchWorld, markTilesDirty } = hostOf(client);
    const hero = heroAt(entry);
    const result = bareResult(
      [
        {
          type: 'CHEST_OPENED',
          payload: { heroId: HERO_ID, coordinates: chest, from: entry, placed: [], toBag: [] },
        },
      ],
      { replayed: true },
    );

    applyWorldResultAction(host, hero, result);

    expect(refetchWorld).toHaveBeenCalledTimes(1);
    expect(markTilesDirty).not.toHaveBeenCalled();
    expect(hero.heroCoordinates).toEqual(entry);
    expect(lootFlightRequest.value).toBeNull();
  });
});

describe('other tool-ring actions leave the hero where he is', () => {
  it('TAKE of a stack next to the hero does not move the hero', () => {
    const server = sceneWorld();
    const entry = { ...server.heroCoordinates! };
    const spot = freeAround(server, entry);
    putTestToken(
      server.map,
      tileAt(server, spot),
      HexObjectFactory.create(fixtureTokenId(HEXOBJECT_KEYS.COINS, spot), HEXOBJECT_KEYS.COINS, {
        quantity: 5,
      }),
    );
    const client = copyOf(server);
    const started = resultOf(actWorld(runOn(server), action(spot, EHexActionType.TAKE)));
    const hero = heroAt(entry);

    applyWorldResultAction(hostOf(client).host, hero, started);

    expect(hero.heroCoordinates).toEqual(entry);
    expect(lootFlightRequest.value).toBeNull();
  });

  it.each(['CUT', 'USE'])('a %s answer without a chest event does not move the hero', (kind) => {
    const { client, entry } = chestScene();
    const hero = heroAt(entry);
    const result = bareResult([{ type: 'HEX_ACTION_STARTED', payload: { actionType: kind } }]);

    applyWorldResultAction(hostOf(client).host, hero, result);

    expect(hero.heroCoordinates).toEqual(entry);
  });
});
