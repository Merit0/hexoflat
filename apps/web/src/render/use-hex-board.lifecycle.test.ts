import { withHeroAt } from '@/test-support/board-fixtures';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { computed, createApp, h, nextTick, ref, shallowRef, type App } from 'vue';
import { Container, EventBoundary, FederatedPointerEvent, Ticker } from 'pixi.js';
import { calcHexPixelPosition } from '@hexoflat/engine/utils/hex-utils';
import { createServerWorld } from '@hexoflat/engine/world/hero-presence-test-setup';
import { testGame } from '@hexoflat/engine/world/game-boards-test-setup';
import { projectWorldSnapshot } from '@hexoflat/engine/world/client-projection';
import type { LocationKey } from '@hexoflat/engine/registry/location-key';
import { HEX_WORLD_SIZE, IDENTITY_CAMERA } from '@/render/board-camera';
import {
  parseBoardSnapshot,
  reachTreeOf,
  type BoardSnapshot,
  heroCellOn,
} from '@/services/world/board-snapshot';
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
import * as tokenLayers from '@/render/layers/token-layer';
import * as previewLayers from '@/render/layers/move-preview-layer';
import { i18n } from '@/i18n';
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

const HERO_AFTER_STEP = { columnIndex: 3, rowIndex: 2 };
const snapshot = shallowRef<BoardSnapshot | null>(null);
const availableWill = ref(50);
let now = 1_000;
let app: App | null = null;
let worldContainer: Container;

function boardSnapshot(location: LocationKey): BoardSnapshot {
  const world = createServerWorld(location, 'wb-1d', 'wb-1d', 'hero-1', { equip: {} }, testGame());
  return parseBoardSnapshot(projectWorldSnapshot(world, 'PLAYER', []));
}

async function mountBoard(initial: BoardSnapshot, setup?: () => void) {
  snapshot.value = initial;
  app = createApp({
    setup() {
      setup?.();
      useHexBoard({
        canvasRef: ref(document.createElement('canvas')),
        canvasSize: computed(() => ({ width: 800, height: 600 })),
        camera: computed(() => IDENTITY_CAMERA),
        snapshot: computed(() => snapshot.value),
        availableWill: computed(() => availableWill.value),
        costLabel: (cost) => i18n.global.t('hexInfo.will', { n: cost }),
        onCellClick: () => {},
      });
      return () => h('div');
    },
  }).use(i18n);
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

function position(coordinates: BoardSnapshot['tokens'][number]['coordinates']) {
  return calcHexPixelPosition({ coordinates }, HEX_WORLD_SIZE.w, HEX_WORLD_SIZE.h);
}

function heroSprite() {
  const [, tokens] = worldContainer.children;
  expect(tokens.children).toHaveLength(1);
  return tokens.children[0];
}

function appliedStep(board: BoardSnapshot): inventorySync.WorldCommandResult {
  return {
    ok: true,
    reach: board.reach,
    mapId: board.boardId,
    hero: {
      locationKey: board.locationKey,
      mapId: board.boardId,
      coordinates: heroCellOn(board),
    },
    revealed: [],
    events: [],
    effects: [],
    steps: [],
    serverNowMs: null,
  };
}

beforeEach(() => {
  availableWill.value = 50;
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

function previewBoard(cost = 2) {
  const initial = boardSnapshot('silesia');
  const via = heroCellOn(initial)!;
  const [unreachable, target] = initial.cells.filter((cell) => cell.kind === 'revealed');
  const hidden = initial.cells.find((cell) => cell.kind === 'hidden')!;
  const reach = [{ at: target.coordinates, via, steps: 1, cost }];
  return { initial: { ...initial, reach: reachTreeOf(reach, via) }, unreachable, hidden, target };
}

function hoverCell(board: BoardSnapshot, cell: BoardSnapshot['cells'][number]) {
  const event = new FederatedPointerEvent(new EventBoundary(worldContainer));
  worldContainer.children[0].children[board.cells.indexOf(cell)].emit('pointerover', event);
  return nextTick();
}

function watchPreview() {
  const sync = vi.fn<previewLayers.MovePreviewLayer['sync']>();
  vi.spyOn(previewLayers, 'createMovePreviewLayer').mockReturnValue({ sync, destroy: vi.fn() });
  return sync;
}

describe('world reach preview', () => {
  it.each(['hidden', 'unreachable'] as const)(
    'REQ-MOVE-47 clears the preview on a %s hover',
    async (kind) => {
      const { initial, target, [kind]: next } = previewBoard();
      const sync = watchPreview();
      await mountBoard(initial);
      await hoverCell(initial, target);
      expect(sync.mock.lastCall?.[0]).toHaveProperty('marker.kind', 'cost');

      await hoverCell(initial, next);

      expect(sync).toHaveBeenLastCalledWith(
        expect.objectContaining({ marker: null, segments: [] }),
      );
    },
  );

  it('REQ-MOVE-50 shows the route without a cost badge when it is free', async () => {
    const { initial, target } = previewBoard(0);
    const sync = watchPreview();
    await mountBoard(initial);

    await hoverCell(initial, target);

    expect(sync).toHaveBeenLastCalledWith(
      expect.objectContaining({ marker: null, reachable: true, segments: [target.coordinates] }),
    );
  });

  it.each([
    [2, true],
    [1, false],
  ] as const)('REQ-MOVE-48 styles cost 2 with %i Will', async (will, reachable) => {
    const { initial, target } = previewBoard();
    const sync = watchPreview();
    await mountBoard(initial);
    availableWill.value = will;

    await hoverCell(initial, target);

    expect(sync).toHaveBeenLastCalledWith(
      expect.objectContaining({ reachable, segments: [target.coordinates] }),
    );
  });

  it('REQ-MOVE-49 clears a visible preview during walk animation', async () => {
    const { initial, target } = previewBoard();
    const sync = watchPreview();
    const animation = Promise.withResolvers<void>();
    const makeTokenLayer = tokenLayers.createTokenLayer;
    vi.spyOn(tokenLayers, 'createTokenLayer').mockImplementation((container) => ({
      ...makeTokenLayer(container),
      playWalk: () => animation.promise,
    }));
    vi.spyOn(inventorySync, 'ensurePresence').mockResolvedValue(true);
    vi.spyOn(inventorySync, 'sendWorldCommand').mockResolvedValue({
      ...appliedStep(initial),
      walk: {
        steps: [{ coordinates: target.coordinates, revealed: [] }],
        stopReason: 'TARGET_REACHED',
      },
    });
    await mountBoard(initial);
    await hoverCell(initial, target);
    expect(sync.mock.lastCall?.[0]).toHaveProperty('marker.kind', 'cost');

    const playback = walkOnServerWorld(
      { locationKey: initial.locationKey, mapId: initial.boardId, heldBoard: () => snapshot.value },
      { type: 'WORLD_MOVE_TO', payload: { target: target.coordinates } },
      () => null,
    );

    try {
      await vi.waitFor(() =>
        expect(sync).toHaveBeenLastCalledWith(
          expect.objectContaining({ segments: [], marker: null }),
        ),
      );
    } finally {
      animation.resolve();
      await playback;
    }
  });

  it.each([
    ['en', 2, '2 Will'],
    ['uk', 2, '2 Волі'],
  ] as const)('REQ-MOVE-50 translates the %s cost %i', async (locale, cost, label) => {
    const original = i18n.global.locale.value;
    i18n.global.locale.value = locale;
    try {
      const { initial, target } = previewBoard(cost);
      const sync = watchPreview();
      await mountBoard(initial);

      await hoverCell(initial, target);

      expect(sync).toHaveBeenLastCalledWith(
        expect.objectContaining({ marker: { kind: 'cost', at: target.coordinates, label } }),
      );
    } finally {
      i18n.global.locale.value = original;
    }
  });
});

describe('world snapshot renderer', () => {
  it('REQ-MOVE-36 places the hero without an animation when no walk was answered', async () => {
    const initial = boardSnapshot('silesia');
    await mountBoard(initial);
    const before = Ticker.shared.count;

    snapshot.value = withHeroAt(initial, HERO_AFTER_STEP);
    await nextTick();

    expect(heroSprite().position).toMatchObject(position(HERO_AFTER_STEP));
    expect(Ticker.shared.count).toBe(before);
  });

  it.each(['camping', 'silesia', 'cave'] as const)(
    'REQ-WB-1d renders snapshot cells for %s with one token layer',
    async (location) => {
      const initial = boardSnapshot(location);

      await mountBoard(initial);

      expect(worldContainer.children).toHaveLength(3);
      expect(worldContainer.children[0].children).toHaveLength(initial.cells.length);
    },
  );

  it('REQ-WB-1d places the hero sprite at the snapshot coordinates', async () => {
    const initial = boardSnapshot('silesia');
    expect(heroCellOn(initial)).not.toBeNull();

    await mountBoard(initial);

    const hero = heroSprite();
    const expected = calcHexPixelPosition(
      { coordinates: heroCellOn(initial)! },
      HEX_WORLD_SIZE.w,
      HEX_WORLD_SIZE.h,
    );
    expect(hero.visible).toBe(true);
    expect(hero.position).toMatchObject(expected);
  });

  it('REQ-TOOL-37 the token layer leaves out the tools by id and keeps the token under them', async () => {
    const sync = vi.fn();
    const makeTokenLayer = tokenLayers.createTokenLayer;
    vi.spyOn(tokenLayers, 'createTokenLayer').mockImplementation((container) => ({
      ...makeTokenLayer(container),
      syncTokens: sync,
    }));
    const initial = boardSnapshot('camping');
    const [tool] = initial.tools;
    const under = { id: 'same-kind-no-tool', kind: tool.kind, coordinates: HERO_AFTER_STEP };
    const token = { id: tool.id, kind: tool.kind, coordinates: HERO_AFTER_STEP };

    await mountBoard({ ...initial, tokens: [...initial.tokens, under, token] });

    expect(sync.mock.lastCall?.[0]).toEqual([...initial.tokens, under]);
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
          background: 'ground.png',
        },
      ],
    }));
    vi.spyOn(inventorySync, 'ensurePresence').mockResolvedValue(true);
    vi.spyOn(inventorySync, 'sendWorldCommand').mockResolvedValue({
      ...appliedStep(withHeroAt(initial, last)),
      walk: { steps, stopReason: 'TARGET_REACHED' },
    });
    await mountBoard(initial);
    const [tiles] = worldContainer.children;
    const hero = heroSprite();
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
    await vi.waitFor(() => expect(heroCellOn(snapshot.value)).toEqual(last));

    expect(hero.position).toMatchObject(position(heroCellOn(initial)!));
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
          ? {
              locationKey: destination.locationKey,
              world: { ...destination, reach: [...destination.reach.values()] },
            }
          : undefined;
      const final = travel ? destination : withHeroAt(source, target);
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
      const createLayer = tokenLayers.createTokenLayer;
      vi.spyOn(tokenLayers, 'createTokenLayer').mockImplementation((container) => {
        const layer = createLayer(container);
        return {
          ...layer,
          playWalk(tokenId, steps, arrive) {
            const { x, y } = heroSprite();
            start({ x, y }, snapshot.value?.boardId);
            return layer.playWalk(tokenId, steps, arrive);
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

      expect(start).toHaveBeenCalledWith(position(heroCellOn(source)!), final.boardId);
      expect(route).not.toHaveBeenCalled();
      tick(200);
      await playback;
      expect(heroSprite().position).toMatchObject(position(heroCellOn(final)!));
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
    vi.spyOn(inventorySync, 'ensurePresence').mockResolvedValue(true);
    vi.spyOn(inventorySync, 'sendWorldCommand').mockResolvedValue({
      ...appliedStep(withHeroAt(initial, HERO_AFTER_STEP)),
      walk: {
        steps: [{ coordinates: HERO_AFTER_STEP, revealed: [] }],
        stopReason: 'TARGET_REACHED',
      },
    });
    const playback = walkOnServerWorld(
      { locationKey: initial.locationKey, mapId: initial.boardId, heldBoard: () => initial },
      { type: 'WORLD_MOVE_TO', payload: { target: HERO_AFTER_STEP } },
      () => null,
    );
    await vi.waitFor(() => expect(Ticker.shared.count).toBeGreaterThan(before));

    unmountBoard();
    await playback;

    expect(Ticker.shared.count).toBe(before);
  });
});
