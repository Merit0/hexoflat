import { afterEach, expect, it, vi } from 'vitest';
import { computed, createApp, h, nextTick, ref, shallowRef, type App } from 'vue';
import { Container } from 'pixi.js';
import { projectWorldSnapshot } from '@hexoflat/engine/world/client-projection';
import { productionGame } from '@hexoflat/engine/world/game-boards-test-setup';
import { createServerWorld } from '@hexoflat/engine/world/hero-presence-test-setup';
import { NO_GEAR } from '@hexoflat/engine/world/hero-sight-test-setup';
import { IDENTITY_CAMERA } from '@/render/board-camera';
import * as tokenLayers from '@/render/layers/token-layer';
import * as inventorySync from '@/services/inventory/inventory-sync';
import { applyWalk } from '@/services/world/apply-walk';
import { parseBoardSnapshot, type BoardSnapshot } from '@/services/world/board-snapshot';
import { walkOnServerWorld } from '@/services/world/served-world';
import { tokenPileAt } from '@/test-support/board-fixtures';
import { useHexBoard } from './use-hex-board';

const canvasApp = vi.hoisted(() => ({ create: vi.fn() }));

vi.mock('@/render/texture-cache', async () => {
  const { Texture } = await import('pixi.js');
  return { getTexture: () => Texture.EMPTY, onTextureReady: () => () => {} };
});
vi.mock('@/render/pixi-app', () => ({ createHexBoardApp: canvasApp.create }));
vi.mock('@/services/player/player-socket', async () =>
  (await import('@/test-support/fake-player-server')).fakePlayerSocketModule(),
);

const MOUNTAIN = { columnIndex: 17, rowIndex: 12 };
const TARGET = { columnIndex: 4, rowIndex: 2 };
const cell = {
  kind: 'revealed' as const,
  coordinates: MOUNTAIN,
  cellType: 'mountain' as const,
  mapConnector: null,
  background: 'ground.png',
};
let app: App;

afterEach(() => {
  app.unmount();
  vi.restoreAllMocks();
});

async function mountBoard(initial: BoardSnapshot) {
  const snapshot = shallowRef(initial);
  const worldContainer = new Container();
  canvasApp.create.mockResolvedValue({
    worldContainer,
    resize: vi.fn(),
    setCamera: vi.fn(),
    renderNow: vi.fn(),
    onFirstFramePresented: vi.fn(),
    destroy: vi.fn(),
  });
  app = createApp({
    setup() {
      useHexBoard({
        canvasRef: ref(document.createElement('canvas')),
        canvasSize: computed(() => ({ width: 800, height: 600 })),
        camera: computed(() => IDENTITY_CAMERA),
        snapshot: computed(() => snapshot.value),
        availableWill: computed(() => 50),
        costLabel: String,
        onCellClick: vi.fn(),
        onCellLeave: vi.fn(),
      });
      return () => h('div');
    },
  });
  app.mount(document.createElement('div'));
  await vi.waitFor(() => expect(worldContainer.children.length).toBeGreaterThan(1));
  return { snapshot, tiles: worldContainer.children[0] };
}

it('REQ-RT-115 a mountain that a walk reveals shows no depleted art before its boulders come', async () => {
  const world = createServerWorld(
    'silesia',
    'silesia',
    'seed',
    'hero-1',
    NO_GEAR,
    productionGame(),
  );
  const initial = parseBoardSnapshot(projectWorldSnapshot(world, 'PLAYER', []));
  const makeTokenLayer = tokenLayers.createTokenLayer;
  const animation = Promise.withResolvers<void>();
  vi.spyOn(tokenLayers, 'createTokenLayer').mockImplementation((container) => ({
    ...makeTokenLayer(container),
    playWalk: async (_id, steps, arrive) => {
      steps.forEach(arrive);
      await animation.promise;
    },
  }));
  vi.spyOn(inventorySync, 'ensurePresence').mockResolvedValue(true);
  vi.spyOn(inventorySync, 'sendWorldCommand').mockResolvedValue({
    ok: true,
    reach: initial.reach,
    mapId: initial.boardId,
    hero: { locationKey: initial.locationKey, mapId: initial.boardId, coordinates: TARGET },
    revealed: [cell],
    revealedTokens: tokenPileAt('boulder', 5, MOUNTAIN),
    walk: { steps: [{ coordinates: TARGET, revealed: [cell] }], stopReason: 'TARGET_REACHED' },
    events: [],
    effects: [],
    steps: [],
    serverNowMs: null,
  });
  const { snapshot, tiles } = await mountBoard(initial);
  const index = initial.cells.findIndex(
    ({ coordinates: at }) =>
      at.columnIndex === MOUNTAIN.columnIndex && at.rowIndex === MOUNTAIN.rowIndex,
  );
  const tile = tiles.children[index];
  const bareTile = tile.children.length;
  expect(tile.eventMode).toBe('none');

  const playback = walkOnServerWorld(
    { locationKey: initial.locationKey, mapId: initial.boardId, heldBoard: () => snapshot.value },
    { type: 'WORLD_MOVE_TO', payload: { target: TARGET } },
    (result) => {
      snapshot.value = applyWalk(initial, result);
      return null;
    },
  );
  await vi.waitFor(() => expect(tile.eventMode).toBe('static'));
  expect(tile.children).toHaveLength(bareTile);
  animation.resolve();
  await playback;
  expect(tile.children).toHaveLength(bareTile);

  snapshot.value = {
    ...snapshot.value,
    tokens: snapshot.value.tokens.filter(({ kind }) => kind !== 'boulder'),
  };
  await nextTick();
  expect(tile.children).toHaveLength(bareTile + 1);
});
