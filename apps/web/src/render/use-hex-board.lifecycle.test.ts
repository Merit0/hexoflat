import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { computed, createApp, defineComponent, h, nextTick, ref, shallowRef, type App } from 'vue';
import { Container, Ticker } from 'pixi.js';
import { calcHexPixelPosition } from '@hexoflat/engine/utils/hex-utils';
import { createServerWorld } from '@hexoflat/engine/world/hero-presence-test-setup';
import { testGame } from '@hexoflat/engine/world/game-boards-test-setup';
import { projectWorldForClient } from '@hexoflat/engine/world/client-projection';
import { serializeWorld } from '@hexoflat/engine/world/server-world';
import type { LocationKey } from '@hexoflat/engine/registry/location-key';
import { HEX_WORLD_SIZE, IDENTITY_CAMERA } from '@/render/board-camera';
import { PORTAL_FX } from '@/render/portal-fx-config';
import { playPortalEnter, portalFxBusy } from '@/render/portal-fx';
import { parseBoardSnapshot, type BoardSnapshot } from '@/services/world/board-snapshot';
import { applyWalk } from '@/services/world/apply-walk';
import {
  cacheServedDocument,
  installTravelledWorlds,
  readCachedWorld,
  walkOnServerWorld,
} from '@/services/world/served-world';
import * as presenceLocation from '@/services/world/presence-location';
import * as locationNavigator from '@/services/world/location-navigator';
import * as inventorySync from '@/services/inventory/inventory-sync';
import * as heroLayers from '@/render/layers/hero-layer';
import { useHexBoard } from './use-hex-board';

const canvasApp = vi.hoisted(() => ({ create: vi.fn() }));

vi.mock('@/render/texture-cache', async () => {
  const { Texture } = await import('pixi.js');
  return { getTexture: () => Texture.EMPTY, onTextureReady: () => () => {} };
});

vi.mock('@/render/pixi-app', () => ({ createHexBoardApp: canvasApp.create }));

const PORTAL = { columnIndex: 4, rowIndex: 4 };
const HERO_AFTER_STEP = { columnIndex: 3, rowIndex: 2 };
const snapshot = shallowRef<BoardSnapshot | null>(null);
let now = 1_000;
let app: App | null = null;
let worldContainer: Container;

function boardSnapshot(location: LocationKey): BoardSnapshot {
  const world = createServerWorld(location, 'wb-1d', 'wb-1d', 'hero-1', { equip: {} }, testGame());
  return parseBoardSnapshot(projectWorldForClient(serializeWorld(world), 'PLAYER'));
}

const Board = defineComponent({
  setup() {
    useHexBoard({
      canvasRef: ref(document.createElement('canvas')),
      canvasSize: computed(() => ({ width: 800, height: 600 })),
      camera: computed(() => IDENTITY_CAMERA),
      snapshot: computed(() => snapshot.value),
      onCellClick: () => {},
    });
    return () => h('div');
  },
});

async function mountBoard(initial: BoardSnapshot) {
  snapshot.value = initial;
  app = createApp(Board);
  app.mount(document.createElement('div'));
  await nextTick();
  await nextTick();
}

function unmountBoard() {
  app?.unmount();
  app = null;
}

function tick(ms: number) {
  now += ms;
  Ticker.shared.update(now);
}

function position(coordinates: NonNullable<BoardSnapshot['heroCoordinates']>) {
  return calcHexPixelPosition({ coordinates }, HEX_WORLD_SIZE.w, HEX_WORLD_SIZE.h);
}

function appliedStep(board: BoardSnapshot): inventorySync.WorldCommandResult {
  return {
    ok: true,
    mapId: board.boardId,
    hero: {
      locationKey: board.locationKey,
      mapId: board.boardId,
      coordinates: board.heroCoordinates,
    },
    revealed: [],
    events: [],
    effects: [],
    steps: [],
    serverNowMs: null,
  };
}

beforeEach(() => {
  worldContainer = new Container();
  canvasApp.create.mockResolvedValue({
    worldContainer,
    resize: () => {},
    setCamera: () => {},
    renderNow: () => {},
    onFirstFramePresented: () => {},
    destroy: () => {},
  });
});

afterEach(() => {
  unmountBoard();
  worldContainer.destroy({ children: true });
  vi.restoreAllMocks();
});

describe('world snapshot renderer', () => {
  it.each(['camping', 'silesia', 'cave'] as const)(
    'REQ-WB-1d renders snapshot cells for %s without a token layer',
    async (location) => {
      const initial = boardSnapshot(location);

      await mountBoard(initial);

      expect(worldContainer.children).toHaveLength(2);
      expect(worldContainer.children[0].children).toHaveLength(initial.cells.length);
    },
  );

  it('REQ-WB-1d places the hero sprite at the snapshot coordinates', async () => {
    const initial = boardSnapshot('silesia');
    expect(initial.heroCoordinates).not.toBeNull();

    await mountBoard(initial);

    const hero = worldContainer.children[1];
    const expected = calcHexPixelPosition(
      { coordinates: initial.heroCoordinates! },
      HEX_WORLD_SIZE.w,
      HEX_WORLD_SIZE.h,
    );
    expect(hero.visible).toBe(true);
    expect(hero.position).toMatchObject(expected);
  });

  it('REQ-MOVE-36 replays the hero steps in order and reveals fog at each arrival', async () => {
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const initial = boardSnapshot('silesia');
    const first = { columnIndex: 3, rowIndex: 2 };
    const last = { columnIndex: 4, rowIndex: 2 };
    const [fogOne, fogTwo] = initial.cells.filter((cell) => cell.kind === 'hidden');
    const steps = [first, last].map((coordinates, index) => ({
      coordinates,
      revealed: [
        {
          kind: 'revealed' as const,
          coordinates: [fogOne, fogTwo][index].coordinates,
          cellType: 'ground' as const,
          mapConnector: null,
          regionId: null,
          background: 'ground.png',
        },
      ],
    }));
    vi.spyOn(inventorySync, 'ensurePresence').mockResolvedValue(true);
    vi.spyOn(inventorySync, 'sendWorldCommand').mockResolvedValue({
      ...appliedStep({ ...initial, heroCoordinates: last }),
      walk: { steps, stopReason: 'TARGET_REACHED' },
    });
    await mountBoard(initial);
    const [tiles, hero] = worldContainer.children;
    const firstFog = tiles.children[initial.cells.indexOf(fogOne)];
    const secondFog = tiles.children[initial.cells.indexOf(fogTwo)];

    const playback = walkOnServerWorld(
      { locationKey: initial.locationKey, mapId: initial.boardId, heldBoard: () => snapshot.value },
      { type: 'WORLD_MOVE_TO', payload: { target: last } },
      (result) => {
        snapshot.value = applyWalk(initial, result);
        return null;
      },
    );
    await vi.waitFor(() => expect(snapshot.value?.heroCoordinates).toEqual(last));

    expect(hero.position).toMatchObject(position(initial.heroCoordinates!));
    expect(firstFog.eventMode).toBe('none');
    expect(secondFog.eventMode).toBe('none');
    tick(200);
    await vi.waitFor(() => expect(firstFog.eventMode).toBe('static'));
    expect(hero.position).toMatchObject(position(first));
    expect(secondFog.eventMode).toBe('none');
    tick(200);
    await playback;
    expect(hero.position).toMatchObject(position(last));
    expect(secondFog.eventMode).toBe('static');
  });

  it.each(['TARGET_REACHED', 'MAP_CONNECTOR'] as const)(
    'REQ-MOVE-41 %s keeps the sprite at the source through the snapshot swap before playback',
    async (stopReason) => {
      vi.spyOn(performance, 'now').mockImplementation(() => now);
      const source = boardSnapshot('silesia');
      const target = { columnIndex: 3, rowIndex: 2 };
      const destination = { ...boardSnapshot('silesia-north'), boardId: 'north-board' };
      const travel =
        stopReason === 'MAP_CONNECTOR'
          ? { locationKey: destination.locationKey, world: destination }
          : undefined;
      const final = travel ? destination : { ...source, heroCoordinates: target };
      const route = vi.spyOn(locationNavigator, 'routeToLocation').mockResolvedValue();
      vi.spyOn(presenceLocation, 'heldLocationKey').mockReturnValue(final.locationKey);
      vi.spyOn(inventorySync, 'ensurePresence').mockResolvedValue(true);
      vi.spyOn(inventorySync, 'sendWorldCommand').mockResolvedValue({
        ...appliedStep(final),
        mapId: source.boardId,
        travel,
        walk: { steps: [{ coordinates: target, revealed: [] }], stopReason },
      });
      const start = vi.fn();
      const createLayer = heroLayers.createHeroLayer;
      vi.spyOn(heroLayers, 'createHeroLayer').mockImplementation((deps) => {
        const layer = createLayer(deps);
        const root = deps.worldContainer.children[1];
        return {
          ...layer,
          playWalk(steps, arrive) {
            start({ x: root.x, y: root.y }, snapshot.value?.boardId);
            return layer.playWalk(steps, arrive);
          },
        };
      });
      await mountBoard(source);

      const playback = walkOnServerWorld(
        { locationKey: source.locationKey, mapId: source.boardId, heldBoard: () => snapshot.value },
        { type: 'WORLD_MOVE_TO', payload: { target } },
        (result) => {
          if (travel) return installTravelledWorlds(result, (board) => (snapshot.value = board));
          snapshot.value = applyWalk(source, result);
          return null;
        },
      );
      await vi.waitFor(() => expect(start).toHaveBeenCalledOnce());

      expect(start).toHaveBeenCalledWith(position(source.heroCoordinates!), final.boardId);
      expect(route).not.toHaveBeenCalled();
      tick(200);
      await playback;
      expect(worldContainer.children[1].position).toMatchObject(position(final.heroCoordinates!));
    },
  );

  it('REQ-MOVE-42 a MAP_MISMATCH refusal evicts its cached board', async () => {
    const board = boardSnapshot('silesia');
    cacheServedDocument(board);
    vi.spyOn(inventorySync, 'ensurePresence').mockResolvedValue(true);
    vi.spyOn(inventorySync, 'sendWorldCommand').mockResolvedValue(
      inventorySync.refusedWorldCommand('MAP_MISMATCH', board.boardId),
    );
    const apply = vi.fn();

    const outcome = await walkOnServerWorld(
      { locationKey: board.locationKey, mapId: board.boardId, heldBoard: () => board },
      { type: 'WORLD_MOVE_TO', payload: { target: HERO_AFTER_STEP } },
      apply,
    );

    expect(outcome).toMatchObject({ kind: 'rejected', code: 'MAP_MISMATCH' });
    expect(apply).not.toHaveBeenCalled();
    expect(readCachedWorld(board.locationKey)).toBeNull();
  });

  it('REQ-WB-1d removes the shared ticker listener when unmounted during a step', async () => {
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const initial = boardSnapshot('camping');
    const before = Ticker.shared.count;
    await mountBoard(initial);
    snapshot.value = { ...initial, heroCoordinates: HERO_AFTER_STEP };
    await nextTick();
    expect(Ticker.shared.count).toBeGreaterThan(before);

    unmountBoard();

    expect(Ticker.shared.count).toBe(before);
  });

  it('REQ-WB-1d clears the busy lock when unmounted during a hero portal animation', async () => {
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    await mountBoard(boardSnapshot('camping'));
    void playPortalEnter(PORTAL);
    tick(PORTAL_FX.enterMs / 3);
    expect(portalFxBusy.value).toBe(true);

    unmountBoard();

    expect(portalFxBusy.value).toBe(false);
  });
});
