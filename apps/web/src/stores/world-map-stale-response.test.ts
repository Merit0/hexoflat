import { tokenIdOn } from '@hexoflat/engine/world/token-commands';
import { serializeWorld } from '@hexoflat/engine/world/server-world';
import { projectWorldSnapshot } from '@hexoflat/engine/world/client-projection';
import { InvalidWorldResponseError } from '@/services/inventory/world-command-result';
import { takeDescentReveal } from '@/services/world/board-reveals';
import { parseBoardSnapshot } from '@/services/world/board-snapshot';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { createApp, defineComponent, toRaw } from 'vue';
import { createServerWorld } from '@hexoflat/engine/world/hero-presence-test-setup';
import { HexObjectFactory } from '@hexoflat/engine/factory/hex-object-factory';
import { HEXOBJECT_KEYS } from '@hexoflat/engine/registry/hexobjects-registry';
import { EHexActionType } from '@hexoflat/engine/enums/hex-action-type';
import type HexMapModel from '@hexoflat/engine/map/models/hex-map-model';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import { getHexNeighbors } from '@hexoflat/engine/utils/hex-utils';
import { PlayerSocket } from '@/services/player/player-socket';
import type { PlayerEnvelope } from '@/services/player/player-socket';
import { inventorySession } from '@/services/inventory/inventory-session';
import { onMapMismatch } from '@/services/world/presence-location';
import { usePresenceRoute } from '@/composables/use-presence-route';
import { readCachedWorld } from '@/services/world/served-world';
import { cachedServerWorld } from '@/services/player/world-sync';
import { apiClient } from '@/api/client';
import {
  fakePresence,
  fakeProgressRow,
  fakeStoreWorld,
  fakeStoredWorld,
  fakeStoredWorldOf,
  sentCommands,
} from '@/test-support/fake-player-server';
import { holdServedWorld, fakeStandIn, seedFakeSession } from '@/test-support/fake-session';
import { useHeroStore } from './hero-store';
import { useHeroToolStore } from './hero-tool-store';
import { useWorldMapStore } from './world-map-store';
import { NO_GEAR } from '@hexoflat/engine/map/hero-fog-test-setup';
import { fixtureTokenId } from '@hexoflat/engine/boards/token-ids-test-setup';
import { putTestToken, testGame } from '@hexoflat/engine/world/game-boards-test-setup';

vi.mock('@/services/player/player-socket', async () =>
  (await import('@/test-support/fake-player-server')).fakePlayerSocketModule(),
);
vi.mock('@/services/world/location-navigator', () => ({
  navigateToLocation: vi.fn(),
  isViewingOtherWorldLocation: vi.fn(() => false),
  routeToLocation: vi.fn(async () => {}),
  replaceLocationRoute: vi.fn(async () => {}),
}));

const HERO = 'hero-1';

const tileOf = (map: HexMapModel, at: IHexCoordinates) =>
  map.tiles.find(
    (tile) =>
      tile.coordinates.columnIndex === at.columnIndex && tile.coordinates.rowIndex === at.rowIndex,
  );

function walkableNeighbour(map: HexMapModel, from: IHexCoordinates): IHexCoordinates {
  return getHexNeighbors(from).find((hex) => {
    const tile = tileOf(map, hex);
    return !!tile && tile.isRevealed && !tokenIdOn(map, tile) && tile.terrain === 'ground';
  })!;
}

function inSilesia() {
  setActivePinia(createPinia());
  const hero = useHeroStore();
  hero.hero.id = HERO;
  seedFakeSession(HERO);
  hero.loadKnowledge();
  holdServedWorld(
    createServerWorld('silesia', 'silesia-map', 'expedition-seed', HERO, NO_GEAR, testGame()),
  );
  fakeStandIn('silesia');
  const world = useWorldMapStore();
  world.goToLocation('silesia');
  return { hero, world, map: fakeStoredWorld('silesia-map')!.map };
}

function showRouteOf(locationKey: 'silesia') {
  const app = createApp(
    defineComponent({
      setup() {
        usePresenceRoute(() => locationKey);
        return () => null;
      },
    }),
  );
  app.mount(document.createElement('div'));
  return app;
}

function moveServerPresence(mapId: string) {
  fakeProgressRow().state.presence = { ...fakePresence()!, mapId };
}

function answerAfterMapChange(type: string, change: () => void) {
  const original = Reflect.get(PlayerSocket.prototype, 'sendWorld');
  return vi.spyOn(PlayerSocket.prototype, 'sendWorld').mockImplementation(async function (
    this: PlayerSocket,
    envelope: PlayerEnvelope,
  ) {
    const answer = await original.call(this, envelope);
    if (envelope.command.type === type) change();
    return answer;
  });
}

function ensureRequests(): string[] {
  return vi
    .mocked(apiClient.post)
    .mock.calls.filter(([path]) => path === '/player/world/ensure')
    .map(([, body]) => (body as { locationKey: string }).locationKey);
}

function stepsSent(): string[] {
  return sentCommands
    .filter((sent) => sent.command.type === 'WORLD_MOVE_TO')
    .map((sent) => (sent.command.payload as { expectedMapId: string }).expectedMapId);
}

function remadeSilesia() {
  return createServerWorld('silesia', 'silesia-remade', 'another-seed', HERO, NO_GEAR, testGame());
}

function remakeServerSilesia(mapId: string) {
  const remade = createServerWorld('silesia', mapId, `${mapId}-seed`, HERO, NO_GEAR, testGame());
  fakeStoreWorld(remade);
  fakeStandIn('silesia');
  return remade;
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

const mismatches = vi.fn();

beforeEach(() => {
  mismatches.mockReset();
  onMapMismatch(mismatches);
  vi.restoreAllMocks();
  vi.stubGlobal('navigator', { locks: { request: (_key: string, run: () => unknown) => run() } });
});

describe('validating current world command responses', () => {
  it('REQ-CMD-04 applies the revision and refetches when command revealed cells are malformed', async () => {
    const { hero, world, map } = inSilesia();
    const view = showRouteOf('silesia');
    const target = walkableNeighbour(map, hero.heroCoordinates!);
    const before = inventorySession.progressRevision;
    const send = Reflect.get(PlayerSocket.prototype, 'sendWorld');
    vi.spyOn(PlayerSocket.prototype, 'sendWorld').mockImplementationOnce(async function (
      this: PlayerSocket,
      envelope,
    ) {
      const response = await send.call(this, envelope);
      Reflect.set(response, 'revealed', [{ kind: 'revealed' }]);
      return response;
    });
    vi.mocked(apiClient.post).mockClear();

    try {
      await expect(world.stepOnServer(target)).rejects.toBeInstanceOf(InvalidWorldResponseError);

      expect(inventorySession.progressRevision).toBe(before + 1);
      expect(ensureRequests()).toEqual(['silesia']);
      await vi.waitFor(() => expect(world.snapshot?.heroCoordinates).toEqual(target));
    } finally {
      view.unmount();
    }
  });

  it('REQ-DELVE-007 queues a revealed descent before applying the step snapshot', async () => {
    const { hero, world, map } = inSilesia();
    const target = walkableNeighbour(map, hero.heroCoordinates!);
    const descent = HexObjectFactory.create(
      fixtureTokenId(HEXOBJECT_KEYS.DELVE_DESCENT, target),
      HEXOBJECT_KEYS.DELVE_DESCENT,
    );
    const tile = tileOf(map, target)!;
    const send = Reflect.get(PlayerSocket.prototype, 'sendWorld');
    vi.spyOn(PlayerSocket.prototype, 'sendWorld').mockImplementationOnce(async function (
      this: PlayerSocket,
      envelope,
    ) {
      const response = await send.call(this, envelope);
      return {
        ...response,
        revealed: [
          {
            kind: 'revealed',
            coordinates: target,
            cellType: 'ground',
            mapConnector: null,
            regionId: null,
            background: tile.hexBackgroundImagePath,
          },
        ],
        events: [
          ...response.events,
          {
            type: 'EFFECT_APPLIED',
            payload: { effectId: 'reveal-object', target },
          },
        ],
      };
    });
    const swap = world.swapMap.bind(world);
    const queued = vi.fn();
    vi.spyOn(world, 'swapMap').mockImplementationOnce((update) => {
      queued(takeDescentReveal('silesia:silesia-map', tile, descent));
      swap(update);
    });

    await world.stepOnServer(target);

    expect(queued).toHaveBeenCalledWith(true);
  });
});

describe('an answer for a map the client no longer shows (MAPFIX-2)', () => {
  it('sends the shown map id with every world command', async () => {
    const { hero, world, map } = inSilesia();
    await world.stepOnServer(walkableNeighbour(map, hero.heroCoordinates!));
    const step = sentCommands.find((sent) => sent.command.type === 'WORLD_MOVE_TO')!;
    expect(step.command.payload).toMatchObject({ expectedMapId: world.currentMapId });
  });

  it('REQ-4: drops a step answer that arrives after the map changed; only the server progress stays', async () => {
    const { hero, world, map } = inSilesia();
    const target = walkableNeighbour(map, hero.heroCoordinates!);
    const silesia = world.snapshot;
    const camp = readCachedWorld('camping')!;
    answerAfterMapChange('WORLD_MOVE_TO', () => world.goToLocation('camping'));

    const moved = await world.stepOnServer(target);

    expect(fakeStoredWorld('silesia-map')!.heroCoordinates).toEqual(target);
    expect(moved).toMatchObject({ ok: false });
    expect(world.currentLocationKey).toBe('camping');
    expect(world.currentMapId).toBe(camp.boardId);
    expect(world.snapshot?.cells).toEqual(camp.cells);
    expect(silesia?.heroCoordinates).not.toEqual(target);
    expect(hero.heroCoordinates).toEqual(camp.heroCoordinates);
    expect(inventorySession.steps).toBe(1);
    expect(hero.hero.heroSteps).toBe(inventorySession.steps);
    expect(useHeroToolStore().actionMessage).toBeNull();
    expect(mismatches).not.toHaveBeenCalled();
  });

  it('REQ-4: drops an action answer that names another map than the one shown', () => {
    const { world, map } = inSilesia();
    const tile = map.tiles.find(
      (t) => t.isRevealed && !tokenIdOn(map, t) && t.terrain === 'ground',
    )!;
    const before = world.snapshot;
    world.applyWorldResult({
      ok: true,
      mapId: 'left-map',
      revealed: [
        {
          kind: 'revealed',
          coordinates: tile.coordinates,
          cellType: 'ground',
          mapConnector: null,
          regionId: null,
          background: '/placement.png',
        },
      ],
      hero: null,
      events: [],
      effects: [{ kind: 'log', source: 'test', text: 'stale' }],
      engagement: null,
      steps: [],
      serverNowMs: null,
    } as never);
    expect(world.snapshot).toBe(before);
  });

  it('REQ-5: a step refused with MAP_MISMATCH is not repeated, and the walk stops', async () => {
    const { hero, world, map } = inSilesia();
    const first = walkableNeighbour(map, hero.heroCoordinates!);
    const second = walkableNeighbour(map, first);
    moveServerPresence('moved-on-server');
    sentCommands.length = 0;

    const moved = await world.stepOnServer(second);

    expect(moved).toMatchObject({ ok: false });
    expect(sentCommands.map((sent) => sent.command.type)).toEqual(['WORLD_MOVE_TO']);
    expect(inventorySession.presence?.mapId).toBe('moved-on-server');
    expect(mismatches).toHaveBeenCalledTimes(1);
    expect(inventorySession.steps).toBe(0);
    expect(hero.hero.heroSteps).toBe(inventorySession.steps);
    expect(useHeroToolStore().actionMessage).toBeNull();
  });

  it('REQ-5: a background tick refused with MAP_MISMATCH does not tick again for that map', async () => {
    const { world, map, hero } = inSilesia();
    const spot = walkableNeighbour(map, hero.heroCoordinates!);
    const served = fakeStoredWorld('silesia-map')!;
    putTestToken(
      served.map,
      tileOf(served.map, spot)!,
      HexObjectFactory.create(
        fixtureTokenId(HEXOBJECT_KEYS.HEALTH_BOTTLE, spot),
        HEXOBJECT_KEYS.HEALTH_BOTTLE,
      ),
    );
    const tile = tileOf(map, spot)!;
    putTestToken(
      toRaw(map),
      toRaw(tile),
      HexObjectFactory.create(
        fixtureTokenId(HEXOBJECT_KEYS.HEALTH_BOTTLE, spot),
        HEXOBJECT_KEYS.HEALTH_BOTTLE,
      ),
    );
    const started = await world.executeHexAction(tile, EHexActionType.TAKE, HEXOBJECT_KEYS.HAND);
    expect(started.ok).toBe(true);
    tile.pendingAction!.endsAt = Date.now() - 1;
    moveServerPresence('moved-on-server');
    sentCommands.length = 0;

    for (let i = 0; i < 5; i += 1) await world.serverTick();

    expect(sentCommands.map((sent) => sent.command.type)).toEqual(['WORLD_TICK']);
    expect(sentCommands[0].command.payload).toMatchObject({ expectedMapId: 'silesia-map' });
    expect(tile.pendingAction).not.toBeNull();
  });

  it('reloads the map the server holds after a MAP_MISMATCH refusal, and the next step walks on it', async () => {
    const { hero, world, map } = inSilesia();
    const view = showRouteOf('silesia');
    const target = walkableNeighbour(map, hero.heroCoordinates!);
    const remade = remadeSilesia();
    fakeStoreWorld(remade);
    fakeStandIn('silesia');
    expect(inventorySession.presence?.mapId).toBe('silesia-remade');
    expect(world.currentMapId).toBe('silesia-map');
    sentCommands.length = 0;

    expect(await world.stepOnServer(target)).toMatchObject({ ok: false });
    await vi.waitFor(() => expect(world.currentMapId).toBe('silesia-remade'));
    expect(hero.heroCoordinates).toEqual(remade.heroCoordinates);

    const next = walkableNeighbour(fakeStoredWorldOf('silesia')!.map, hero.heroCoordinates!);
    expect(await world.stepOnServer(next)).toMatchObject({ ok: true, moved: true });
    expect(
      sentCommands
        .filter((sent) => sent.command.type === 'WORLD_MOVE_TO')
        .map((sent) => (sent.command.payload as { expectedMapId: string }).expectedMapId),
    ).toEqual(['silesia-map', 'silesia-remade']);
    view.unmount();
  });

  it('REQ-6: a MAP_MISMATCH refusal reloads the world exactly once and the refused step is not sent again', async () => {
    const { hero, world, map } = inSilesia();
    const view = showRouteOf('silesia');
    const target = walkableNeighbour(map, hero.heroCoordinates!);
    remakeServerSilesia('silesia-remade');
    sentCommands.length = 0;
    vi.mocked(apiClient.post).mockClear();

    expect(await world.stepOnServer(target)).toMatchObject({ ok: false });
    await vi.waitFor(() => expect(world.currentMapId).toBe('silesia-remade'));
    await settle();

    expect(ensureRequests()).toEqual(['silesia']);
    expect(stepsSent()).toEqual(['silesia-map']);
    expect(world.worldLoadFailed).toBe(false);
    view.unmount();
  });

  it('REQ-7: a second MAP_MISMATCH after the reload shows the world load error and reloads no more', async () => {
    const { hero, world, map } = inSilesia();
    const view = showRouteOf('silesia');
    remakeServerSilesia('silesia-remade');
    expect(await world.stepOnServer(walkableNeighbour(map, hero.heroCoordinates!))).toMatchObject({
      ok: false,
    });
    await vi.waitFor(() => expect(world.currentMapId).toBe('silesia-remade'));
    await settle();
    remakeServerSilesia('silesia-third');
    sentCommands.length = 0;
    vi.mocked(apiClient.post).mockClear();

    const next = walkableNeighbour(fakeStoredWorldOf('silesia')!.map, hero.heroCoordinates!);
    expect(await world.stepOnServer(next)).toMatchObject({ ok: false });
    await vi.waitFor(() => expect(world.worldLoadFailed).toBe(true));
    await settle();

    expect(world.map).toBeNull();
    expect(world.currentLocationKey).toBe('silesia');
    expect(ensureRequests()).toEqual([]);
    expect(stepsSent()).toEqual(['silesia-remade']);
    view.unmount();
  });

  it('REQ-8: a dropped stale step evicts the cached document of its location, and the next entry there asks the server', async () => {
    const { hero, world, map } = inSilesia();
    const target = walkableNeighbour(map, hero.heroCoordinates!);
    answerAfterMapChange('WORLD_MOVE_TO', () => world.goToLocation('camping'));

    expect(await world.stepOnServer(target)).toMatchObject({ ok: false });
    expect(cachedServerWorld('silesia')).toBeNull();
    expect(cachedServerWorld('camping')).not.toBeNull();
    vi.mocked(apiClient.post).mockClear();

    world.goToLocation('silesia');
    await vi.waitFor(() => expect(world.currentLocationKey).toBe('silesia'));

    expect(ensureRequests()).toEqual(['silesia']);
    expect(world.worldLoadFailed).toBe(false);
    expect(world.currentMapId).toBe('silesia-map');
    expect(hero.heroCoordinates).toEqual(target);
  });

  it('REQ-8: keeps the cached document when its location already shows a newer map', async () => {
    const { hero, world, map } = inSilesia();
    const target = walkableNeighbour(map, hero.heroCoordinates!);
    const remade = remadeSilesia();
    answerAfterMapChange('WORLD_MOVE_TO', () => {
      holdServedWorld(remade);
      world.swapMap({
        kind: 'served',
        served: parseBoardSnapshot(projectWorldSnapshot(serializeWorld(remade), 'PLAYER', [])),
      });
    });

    expect(await world.stepOnServer(target)).toMatchObject({ ok: false });

    expect(world.currentMapId).toBe('silesia-remade');
    expect(readCachedWorld('silesia')?.boardId).toBe('silesia-remade');
  });
});
