import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, h, nextTick, type App } from 'vue';
import { createPinia, setActivePinia } from 'pinia';
import type { BoardId } from '@hexoflat/engine/boards/board-id';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import { coordinateKey, getHexNeighbors } from '@hexoflat/engine/utils/hex-utils';
import { apiClient } from '@/api/client';
import { i18n } from '@/i18n';
import WorldMapBoard from '@/a-game-scenes/map-scene/components/world-map-board.vue';
import { effortQuestion } from '@/composables/use-effort-step';
import HeroEquipBoard from '@/a-game-scenes/inventory-scene/components/hero-equip-board.vue';
import { knowledgePanelMode } from '@/composables/use-knowledge-panel';
import * as inventorySync from '@/services/inventory/inventory-sync';
import { inventorySession } from '@/services/inventory/inventory-session';
import { refusedWorldCommand } from '@/services/inventory/world-command-result';
import { useBannerMessageStore } from '@/stores/banner-message-store';
import { useHeroInventoryStore } from '@/stores/hero-inventory-store';
import { useHeroStashStore } from '@/stores/hero-stash-store';
import { useHeroStore } from '@/stores/hero-store';
import { useOverlayStore } from '@/stores/overlay-store';
import { useTraderStore } from '@/stores/trader-store';
import { useUiSettingsStore } from '@/stores/ui-settings-store';
import { useWorldMapStore } from '@/stores/world-map-store';
import {
  fakeBoardSnapshot,
  fakeStandAt,
  fakeWorldSnapshot,
  seedFakeSession,
} from '@/test-support/fake-session';
import type { ToolRing } from '@/tool-ring/tool-ring';
import { useMapToolRing } from './use-map-tool-ring';

vi.mock('@/services/player/player-socket', async () =>
  (await import('@/test-support/fake-player-server')).fakePlayerSocketModule(),
);
vi.mock('@/services/world/location-navigator', () => ({ routeToLocation: vi.fn() }));
type CellCallback = (at: IHexCoordinates) => void;
const board = vi.hoisted(() => ({}) as { onCellClick: CellCallback; onCellHover: CellCallback });
vi.mock('@/render/use-hex-board', () => ({
  useHexBoard: (options: typeof board) => Object.assign(board, options),
}));

const HERO_CELL = { columnIndex: 9, rowIndex: 7 };

type Sent = { type: string; payload: Record<string, unknown> };
let app: App;
let host: HTMLElement;
let ring: ToolRing;
let sent: Sent[];
let refuseWith: string | null;
let gate: Promise<void>;
let serverHand: { id: string; coordinates: IHexCoordinates } | null;

const toolHexes = () => host.querySelectorAll<HTMLElement>('[data-testid="tool-hex-tile"]');
const typesSent = () => sent.map(({ type }) => type);
const idle = async () => {
  await vi.waitFor(() => expect(ring.settled()).toBeNull());
  await nextTick();
};

function answerTool({ type, payload }: Sent): inventorySync.WorldCommandResult {
  const { snapshot } = useWorldMapStore();
  const mapId = payload.expectedMapId as BoardId;
  if (refuseWith) return refusedWorldCommand(refuseWith, mapId);
  const out = snapshot!.tokens.find(({ id }) => id.includes(':hand:'));
  const removed = out && {
    type: 'TOKEN_REMOVED' as const,
    payload: { tokenId: out.id, boardId: mapId, at: out.coordinates },
  };
  serverHand =
    type === 'TOOL_PLACE'
      ? { id: payload.toolId as string, coordinates: payload.cell as IHexCoordinates }
      : null;
  const placed = type === 'TOOL_PLACE' && {
    type: 'TOKEN_PLACED' as const,
    payload: {
      tokenId: payload.toolId as string,
      boardId: mapId,
      at: payload.cell as IHexCoordinates,
    },
  };
  return {
    ...refusedWorldCommand('', mapId),
    ok: true,
    reach: snapshot!.reach,
    tokenEvents: [removed, placed].filter((event) => !!event),
  };
}

const CAMP = { locationKey: 'camping', heroCell: HERO_CELL, will: 20 } as const;
const ROAD_WITHOUT_WILL = {
  locationKey: 'silesia',
  heroCell: { columnIndex: 5, rowIndex: 8 },
  will: 0,
} as const;

async function mount(
  prepare?: () => void,
  { locationKey, heroCell, will }: typeof CAMP | typeof ROAD_WITHOUT_WILL = CAMP,
) {
  const pinia = createPinia();
  setActivePinia(pinia);
  seedFakeSession('hero-1', { will });
  fakeStandAt(locationKey, heroCell);
  const world = useWorldMapStore();
  const send = inventorySync.sendWorldCommand;
  vi.spyOn(inventorySync, 'sendWorldCommand').mockImplementation(async (type, payload) => {
    sent.push({ type, payload });
    if (!type.startsWith('TOOL_')) return send(type, payload);
    await gate;
    return answerTool({ type, payload });
  });
  vi.mocked(apiClient.get).mockImplementation(() => {
    const served = fakeWorldSnapshot() as { tokens: unknown[]; reach: unknown[] };
    const answer = serverHand
      ? { ...served, reach: [], tokens: [...served.tokens, { ...serverHand, kind: 'hand' }] }
      : served;
    return Promise.resolve(answer as never);
  });
  world.goToLocation(locationKey);
  prepare?.();
  host = document.createElement('div');
  app = createApp({
    setup() {
      ring = useMapToolRing();
      return () => [
        h(WorldMapBoard, { stageElement: null, snapshot: world.snapshot, referenceFrame: null }),
        h(HeroEquipBoard),
      ];
    },
  });
  app.use(pinia).use(i18n).mount(host);
  await nextTick();
  return { world, hand: world.snapshot!.tools[0]?.id, near: ring.places.value };
}

function pressEscape() {
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
}

beforeEach(() => {
  sent = [];
  refuseWith = null;
  serverHand = null;
  gate = Promise.resolve();
});
afterEach(() => {
  app.unmount();
  knowledgePanelMode.value = null;
  vi.restoreAllMocks();
});

const walkTarget = (world: ReturnType<typeof useWorldMapStore>) =>
  getHexNeighbors(world.heroCell!).find((at) =>
    world.snapshot!.reach.has(`${at.columnIndex}:${at.rowIndex}`),
  )!;

function putToolInFirstSnapshot() {
  const world = useWorldMapStore();
  const snapshot = world.snapshot;
  const [{ id, kind }] = snapshot!.tools;
  const token = { id, kind, coordinates: getHexNeighbors(world.heroCell!)[0] };
  world.swapMap({
    kind: 'updated',
    served: { ...snapshot!, tokens: [...snapshot!.tokens, token] },
  });
}

describe('REQ-TOOL-33 the board while a tool is out', () => {
  it('turns the tool by pointer and click, the hero stays, and walks after put back', async () => {
    const { world, near } = await mount();
    const target = walkTarget(world);
    ring.takeNext(near[0]);
    await idle();

    board.onCellHover(near[1]);
    await idle();
    board.onCellClick(target);
    await idle();
    expect(typesSent()).not.toContain('WORLD_MOVE_TO');
    expect(useBannerMessageStore().text).toBeNull();

    pressEscape();
    await nextTick();
    expect(toolHexes()).toHaveLength(0);
    board.onCellClick(target);
    await vi.waitFor(() => expect(world.heroCell).toMatchObject(target));

    expect(typesSent().slice(-2)).toEqual(['TOOL_RETURN', 'WORLD_MOVE_TO']);
  });

  it('puts the tool back with the "-" button', async () => {
    const { near } = await mount();
    ring.takeNext(near[0]);
    await idle();

    host.querySelector<HTMLElement>('[data-testid="tool-hide-button"]')!.click();
    await idle();

    expect(toolHexes()).toHaveLength(0);
    expect(typesSent().at(-1)).toBe('TOOL_RETURN');
  });

  it.each([
    [
      'the quest panel',
      () => (knowledgePanelMode.value = 'quests'),
      () => (knowledgePanelMode.value = null),
    ],
    ['the stash', () => (useHeroStashStore().isOpen = true), () => useHeroStashStore().close()],
    [
      'an overlay',
      () => useOverlayStore().openOverlay('settings'),
      () => useOverlayStore().closeTop(),
    ],
    [
      'the item details',
      () => (useHeroInventoryStore().selectedItemId = 'item'),
      () => useHeroInventoryStore().clearSelection(),
    ],
  ])('Escape belongs to %s first, then to the tool', async (_name, open, close) => {
    const { near } = await mount();
    ring.takeNext(near[0]);
    await idle();
    open();

    pressEscape();
    expect(ring.shown.value).not.toBeNull();
    close();
    pressEscape();
    expect(ring.shown.value).toBeNull();
    await idle();
  });
});

it.each([
  ['a running action', () => (useHeroStore().isHeroMoving = true)],
  ['the Book of Will', () => (knowledgePanelMode.value = 'hall')],
  ['the quest panel', () => (knowledgePanelMode.value = 'quests')],
  ['the stash', () => (useHeroStashStore().isOpen = true)],
  ['the shop', () => useTraderStore().open('ilva')],
  ['a modal overlay', () => useOverlayStore().openOverlay('settings')],
])('REQ-TOOL-31 the wheel takes nothing during %s', async (_name, block) => {
  const { near } = await mount();
  block();

  ring.takeNext(near[0]);
  await nextTick();

  expect(ring.shown.value).toBeNull();
  expect(sent).toEqual([]);
});

it.each([
  ['the wheel', (near: IHexCoordinates) => ring.takeNext(near)],
  ['USE', () => ring.place(ring.tools.value[0].id)],
])('REQ-TOOL-44 %s closes an open step question without an answer', async (_name, take) => {
  const { world, near } = await mount(undefined, ROAD_WITHOUT_WILL);
  const panel = () => host.querySelector('[data-testid="effort-step"]');
  const [first, second] = near.filter((at) => world.snapshot!.reach.has(coordinateKey(at)));
  board.onCellClick(first);
  await vi.waitFor(() => expect(panel()).not.toBeNull());
  await vi.waitFor(() => expect(useHeroStore().isHeroMoving).toBe(false));

  take(near[0]);
  await idle();
  expect(toolHexes()).toHaveLength(1);
  expect(panel()).toBeNull();
  expect(effortQuestion.value).toBeNull();

  pressEscape();
  await idle();
  expect(toolHexes()).toHaveLength(0);
  board.onCellClick(second);
  await vi.waitFor(() => expect(effortQuestion.value?.target).toEqual(second));
  expect(panel()).not.toBeNull();
  expect(typesSent()).not.toContain('ANSWER_EFFORT_STEP');
});

it('REQ-TOOL-32 a refusal shows the banner and returns the hex to the snapshot cell', async () => {
  const { near } = await mount();
  ring.takeNext(near[0]);
  await idle();
  refuseWith = 'TOOL_CELL_NOT_IN_RING';

  ring.aim(near[1]);
  await idle();

  expect(ring.shown.value?.cell).toEqual(near[0]);
  expect(useBannerMessageStore().text).toContain('TOOL_CELL_NOT_IN_RING');
});

it('REQ-TOOL-39 a refusal with an empty server ring removes the hex and a click walks', async () => {
  const { world, near } = await mount();
  const target = walkTarget(world);
  ring.takeNext(near[0]);
  await idle();
  expect(toolHexes()).toHaveLength(1);
  serverHand = null;
  refuseWith = 'TOOL_RING_EMPTY';

  pressEscape();
  await idle();

  expect(toolHexes()).toHaveLength(0);
  board.onCellClick(target);
  await vi.waitFor(() => expect(world.heroCell).toMatchObject(target));
  expect(typesSent()).toEqual(['TOOL_PLACE', 'TOOL_RETURN', 'WORLD_MOVE_TO']);
});

it('REQ-TOOL-40 a refusal stands the hex on the cell where the server has the hand', async () => {
  const { hand, near } = await mount();
  ring.takeNext(near[0]);
  await idle();
  serverHand = { id: hand, coordinates: near[3] };
  refuseWith = 'TOOL_CELL_NOT_IN_RING';

  ring.aim(near[1]);
  await idle();

  expect(toolHexes()).toHaveLength(1);
  expect(toolHexes()[0].dataset.cell).toBe(`${near[3].columnIndex}:${near[3].rowIndex}`);
});

describe('REQ-TOOL-35 reload and board change', () => {
  it('returns the tool of the first snapshot and draws no hex', async () => {
    const { world } = await mount(putToolInFirstSnapshot);

    expect(toolHexes()).toHaveLength(0);
    await idle();

    expect(typesSent()).toEqual(['TOOL_RETURN']);
    expect(world.snapshot!.tokens.some(({ kind }) => kind === 'hand')).toBe(false);
  });

  it('draws nothing for a late answer of the old board', async () => {
    const pending = Promise.withResolvers<void>();
    gate = pending.promise;
    const { world, near } = await mount();
    ring.takeNext(near[0]);
    await vi.waitFor(() => expect(typesSent()).toEqual(['TOOL_PLACE']));
    refuseWith = 'TOOL_NOT_AVAILABLE';
    const next = fakeBoardSnapshot('silesia');

    world.swapMap({ kind: 'served', served: next });
    await nextTick();
    expect(toolHexes()).toHaveLength(0);
    pending.resolve();
    await idle();

    expect(toolHexes()).toHaveLength(0);
    expect(world.snapshot).toEqual(next);
    expect(useBannerMessageStore().text).toBeNull();
  });
});

it('REQ-TOOL-36 without tools the wheel sends nothing and the hero walks', async () => {
  const { world, near } = await mount(() => {
    const world = useWorldMapStore();
    const snapshot = world.snapshot;
    world.swapMap({ kind: 'updated', served: { ...snapshot!, tools: [] } });
  });
  const target = walkTarget(world);

  ring.takeNext(near[0]);
  await nextTick();
  expect(toolHexes()).toHaveLength(0);
  board.onCellClick(target);
  await vi.waitFor(() => expect(world.heroCell).toMatchObject(target));

  expect(typesSent()).toEqual(['WORLD_MOVE_TO']);
});

it('REQ-TOOL-37 the tool is drawn once, on the pointed cell', async () => {
  const { hand, near } = await mount();

  ring.takeNext(near[2]);
  await nextTick();
  expect(toolHexes()).toHaveLength(1);
  await idle();

  const [hex] = toolHexes();
  expect(toolHexes()).toHaveLength(1);
  expect(hex.dataset.toolId).toBe(hand);
  expect(hex.dataset.cell).toBe(`${near[2].columnIndex}:${near[2].rowIndex}`);
});

describe('the tool ring switched off in Settings', () => {
  const switchRing = async (on: boolean) => {
    useUiSettingsStore().setToolRingEnabled(on);
    await nextTick();
  };
  const handsInSlots = () => host.querySelectorAll('[data-testid^="equip-token-hero-1:hand:"]');
  const useButtons = () => host.querySelectorAll('[data-testid^="equip-token-use-button-"]');
  const wheel = async () => {
    const event = new WheelEvent('wheel', { deltaY: 1, cancelable: true });
    host.querySelector('[data-testid="hex-map"]')!.dispatchEvent(event);
    await nextTick();
  };
  const walk = async (world: ReturnType<typeof useWorldMapStore>) => {
    const target = walkTarget(world);
    board.onCellClick(target);
    await vi.waitFor(() => expect(world.heroCell).toMatchObject(target));
  };
  afterEach(() => {
    vi.unstubAllEnvs();
    localStorage.clear();
  });

  it('REQ-TOOL-51 no wheel, no USE, no hex; the hands stay in their slots and a click walks', async () => {
    const { world, hand, near } = await mount();
    expect(useButtons()).toHaveLength(2);

    await switchRing(false);
    await wheel();
    ring.takeNext(near[0]);
    ring.place(hand);
    await nextTick();

    expect(sent).toEqual([]);
    expect(toolHexes()).toHaveLength(0);
    expect(useButtons()).toHaveLength(0);
    expect(handsInSlots()).toHaveLength(2);
    await walk(world);
    expect(typesSent()).toEqual(['WORLD_MOVE_TO']);
  });

  it('REQ-TOOL-52 on again without a reload: the wheel and USE work', async () => {
    await mount();
    await switchRing(false);
    await switchRing(true);

    await wheel();
    await idle();
    expect(toolHexes()).toHaveLength(1);
    pressEscape();
    await idle();
    expect(useButtons()).toHaveLength(2);
    (useButtons()[1] as HTMLElement).click();
    await idle();

    expect(toolHexes()).toHaveLength(1);
    expect(typesSent()).toEqual(['TOOL_PLACE', 'TOOL_RETURN', 'TOOL_PLACE']);
  });

  it('REQ-TOOL-53 with a tool out: one TOOL_RETURN, then no ring, and the hero walks', async () => {
    const { world, near } = await mount();
    ring.takeNext(near[0]);
    await idle();
    const answer = Promise.withResolvers<void>();
    gate = answer.promise;

    useOverlayStore().openOverlay('settings');
    await switchRing(false);
    await vi.waitFor(() => expect(typesSent()).toEqual(['TOOL_PLACE', 'TOOL_RETURN']));
    expect(useButtons()).toHaveLength(2);
    answer.resolve();
    await vi.waitFor(() => expect(useButtons()).toHaveLength(0));

    expect(useUiSettingsStore().toolRingEnabled).toBe(false);
    expect(toolHexes()).toHaveLength(0);
    useOverlayStore().closeTop();
    await walk(world);
    expect(typesSent()).toEqual(['TOOL_PLACE', 'TOOL_RETURN', 'WORLD_MOVE_TO']);
  });

  it('REQ-TOOL-53 a refusal keeps the toggle on, the tool out and shows the banner', async () => {
    const { near } = await mount();
    ring.takeNext(near[0]);
    await idle();
    refuseWith = 'TOOL_NOT_AVAILABLE';

    await switchRing(false);
    await vi.waitFor(() => expect(useUiSettingsStore().toolRingEnabled).toBe(true));
    await idle();

    expect(toolHexes()).toHaveLength(1);
    expect(useButtons()).toHaveLength(2);
    expect(useBannerMessageStore().text).toContain('TOOL_NOT_AVAILABLE');
  });

  it.each([
    ['offline', 'player.sync.offline'],
    ['taken-over', 'player.sync.takenOver'],
  ] as const)('REQ-TOOL-53 no answer while %s keeps the toggle on', async (status, text) => {
    const { near } = await mount();
    ring.takeNext(near[0]);
    await idle();
    inventorySession.status = status;
    refuseWith = 'OFFLINE';

    await switchRing(false);
    await vi.waitFor(() => expect(useUiSettingsStore().toolRingEnabled).toBe(true));

    expect(toolHexes()).toHaveLength(1);
    expect(useBannerMessageStore().text).toBe(i18n.global.t(text));
  });

  it.each([
    ['before the map screen', true],
    ['after the map screen opens', false],
  ])(
    'REQ-TOOL-54 the choice read %s: the tool on the board is returned and the hero walks',
    async (_name, isReadFirst) => {
      const { world } = await mount(() => {
        putToolInFirstSnapshot();
        if (isReadFirst) useUiSettingsStore().setToolRingEnabled(false);
      });
      if (!isReadFirst) await switchRing(false);
      await vi.waitFor(() => expect(useButtons()).toHaveLength(0));

      expect(typesSent()).toEqual(['TOOL_RETURN']);
      expect(toolHexes()).toHaveLength(0);
      expect(useUiSettingsStore().toolRingEnabled).toBe(false);
      await walk(world);
      expect(typesSent()).toEqual(['TOOL_RETURN', 'WORLD_MOVE_TO']);
    },
  );

  it('REQ-TOOL-55 outside dev mode the ring is on, whatever is stored', async () => {
    vi.stubEnv('DEV', false);
    await mount(() => useUiSettingsStore().setToolRingEnabled(false));

    await wheel();
    await idle();

    expect(toolHexes()).toHaveLength(1);
    expect(useButtons()).toHaveLength(2);
  });
});
