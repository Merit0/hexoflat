import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, h, nextTick, type App } from 'vue';
import { createPinia, setActivePinia } from 'pinia';
import { getPrototype } from '@hexoflat/engine';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import { coordinateKey, getHexNeighbors } from '@hexoflat/engine/utils/hex-utils';
import { apiClient } from '@/api/client';
import { i18n } from '@/i18n';
import WorldMapBoard from '@/a-game-scenes/map-scene/components/world-map-board.vue';
import { effortQuestion } from '@/composables/use-effort-step';
import HeroEquipBoard from '@/a-game-scenes/inventory-scene/components/hero-equip-board.vue';
import { knowledgePanelMode } from '@/composables/use-knowledge-panel';
import * as inventorySync from '@/services/inventory/inventory-sync';
import { useBannerMessageStore } from '@/stores/banner-message-store';
import { useHeroInventoryStore } from '@/stores/hero-inventory-store';
import { useHeroStashStore } from '@/stores/hero-stash-store';
import { useHeroStore } from '@/stores/hero-store';
import { useOverlayStore } from '@/stores/overlay-store';
import { useTraderStore } from '@/stores/trader-store';
import { useUiSettingsStore } from '@/stores/ui-settings-store';
import { useWorldMapStore } from '@/stores/world-map-store';
import { fakeBoardSnapshot, fakeStandAt, seedFakeSession } from '@/test-support/fake-session';
import { sentCommands } from '@/test-support/fake-player-server';
import type { BoardSnapshot } from '@/services/world/board-snapshot';
import type { ToolRing } from '@/tool-ring/tool-ring';
import { useMapToolRing } from './use-map-tool-ring';

vi.mock('@/services/player/player-socket', async () =>
  (await import('@/test-support/fake-player-server')).fakePlayerSocketModule(),
);
vi.mock('@/services/world/location-navigator', () => ({ routeToLocation: vi.fn() }));
type CellCallback = (at: IHexCoordinates) => void;
interface BoardInput {
  onCellClick: CellCallback;
  onCellHover: CellCallback;
  snapshot: { readonly value: BoardSnapshot | null };
}
const board = vi.hoisted(() => ({}) as BoardInput);
vi.mock('@/render/use-hex-board', () => ({
  useHexBoard: (options: typeof board) => Object.assign(board, options),
}));

const HERO_CELL = { columnIndex: 9, rowIndex: 7 };

let app: App;
let host: HTMLElement;
let ring: ToolRing;
let sent: string[];

const toolHexes = () => host.querySelectorAll<HTMLElement>('[data-testid="tool-hex-tile"]');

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
  vi.spyOn(inventorySync, 'sendWorldCommand').mockImplementation((type, payload) => {
    sent.push(type);
    return send(type, payload);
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
});
afterEach(() => {
  app.unmount();
  knowledgePanelMode.value = null;
  localStorage.clear();
  vi.restoreAllMocks();
});

const walkTarget = (world: ReturnType<typeof useWorldMapStore>) =>
  getHexNeighbors(world.heroCell!).find((at) =>
    world.snapshot!.reach.has(`${at.columnIndex}:${at.rowIndex}`),
  )!;

describe('REQ-TOOL-33 the board while a tool is out', () => {
  it('turns the tool by pointer and click, the hero stays, and walks after put back', async () => {
    const { world, near } = await mount();
    const target = walkTarget(world);
    ring.takeNext(near[0]);
    await nextTick();

    board.onCellHover(near[1]);
    await nextTick();
    board.onCellClick(target);
    await nextTick();
    expect(sent).not.toContain('WORLD_MOVE_TO');
    expect(useBannerMessageStore().text).toBeNull();

    pressEscape();
    await nextTick();
    expect(toolHexes()).toHaveLength(0);
    board.onCellClick(target);
    await vi.waitFor(() => expect(world.heroCell).toMatchObject(target));

    expect(sent).toEqual(['WORLD_MOVE_TO']);
  });

  it('puts the tool back with the "-" button', async () => {
    const { near } = await mount();
    ring.takeNext(near[0]);
    await nextTick();

    host.querySelector<HTMLElement>('[data-testid="tool-hide-button"]')!.click();
    await nextTick();

    expect(toolHexes()).toHaveLength(0);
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
    await nextTick();
    open();

    pressEscape();
    expect(ring.shown.value).not.toBeNull();
    close();
    pressEscape();
    expect(ring.shown.value).toBeNull();
    await nextTick();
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
  await nextTick();
  expect(toolHexes()).toHaveLength(1);
  expect(panel()).toBeNull();
  expect(effortQuestion.value).toBeNull();

  pressEscape();
  await nextTick();
  expect(toolHexes()).toHaveLength(0);
  board.onCellClick(second);
  await vi.waitFor(() => expect(effortQuestion.value?.target).toEqual(second));
  expect(panel()).not.toBeNull();
  expect(sent).not.toContain('ANSWER_EFFORT_STEP');
});

describe('REQ-TOOL-35 reload and board change', () => {
  it('a new map screen starts with an empty ring', async () => {
    const { near } = await mount();
    ring.takeNext(near[0]);
    await nextTick();
    expect(toolHexes()).toHaveLength(1);
    app.unmount();

    await mount();

    expect(toolHexes()).toHaveLength(0);
  });

  it('the hex is gone as soon as another board opens', async () => {
    const { world, near } = await mount();
    ring.takeNext(near[0]);

    world.swapMap({ kind: 'served', served: fakeBoardSnapshot('silesia') });
    expect(ring.shown.value).toBeNull();
    await nextTick();

    expect(toolHexes()).toHaveLength(0);
  });
});

it('REQ-TOOL-33 no walk preview is drawn while a tool is out', async () => {
  const { world, near } = await mount();
  const { reach } = world.snapshot!;
  expect(reach.size).toBeGreaterThan(0);
  expect(board.snapshot.value?.reach).toBe(reach);

  ring.takeNext(near[0]);
  expect(board.snapshot.value?.reach.size).toBe(0);
  expect(board.snapshot.value?.tokens).toBe(world.snapshot!.tokens);
  ring.putBack();

  expect(board.snapshot.value?.reach).toBe(reach);
});

it('REQ-TOOL-57 take, move, switch, put back, USE and the toggle send no request', async () => {
  const { near } = await mount();
  const requests = vi.mocked(apiClient.get).mock.calls.length;
  const settings = useUiSettingsStore();
  const [weapon, shield] = ring.tools.value;
  const outNow = async () => {
    await nextTick();
    return [...toolHexes()].map(({ dataset }) => [dataset.toolId, dataset.cell]);
  };

  ring.takeNext(near[0]);
  expect(await outNow()).toEqual([[weapon.id, coordinateKey(near[0])]]);
  board.onCellHover(near[1]);
  expect(await outNow()).toEqual([[weapon.id, coordinateKey(near[1])]]);
  ring.takeNext(near[0]);
  expect(await outNow()).toEqual([[shield.id, coordinateKey(near[1])]]);
  pressEscape();
  expect(await outNow()).toEqual([]);
  host.querySelector<HTMLElement>(`[data-testid="equip-token-use-button-${shield.id}"]`)!.click();
  expect(await outNow()).toEqual([[shield.id, coordinateKey(near[0])]]);
  settings.setToolRingEnabled(false);
  expect(await outNow()).toEqual([]);
  settings.setToolRingEnabled(true);
  expect(await outNow()).toEqual([]);

  expect(sent).toEqual([]);
  expect(sentCommands).toEqual([]);
  expect(vi.mocked(apiClient.get).mock.calls).toHaveLength(requests);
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

  expect(sent).toEqual(['WORLD_MOVE_TO']);
});

it('REQ-TOOL-37 the tool is drawn once, on the pointed cell', async () => {
  const { hand, near } = await mount();

  ring.takeNext(near[2]);
  await nextTick();
  expect(toolHexes()).toHaveLength(1);
  await nextTick();

  const [hex] = toolHexes();
  expect(toolHexes()).toHaveLength(1);
  expect(hex.dataset.toolId).toBe(hand);
  expect(hex.dataset.cell).toBe(`${near[2].columnIndex}:${near[2].rowIndex}`);
});

describe('REQ-TOOL-60 the tool on the map is the tool of its slot', () => {
  const pictureOf = (element: Element) =>
    element.querySelector<HTMLElement>('.tool-icon, .icon')!.style.backgroundImage;
  const slotOf = (id: string) => host.querySelector(`[data-testid="equip-token-${id}"]`);

  it('shows the new data of the same id on the hex and in the slot, and stays out', async () => {
    const { world, hand, near } = await mount();
    ring.takeNext(near[2]);
    await nextTick();
    const before = pictureOf(toolHexes()[0]);
    const snapshot = world.snapshot!;
    const tools = snapshot.tools.map((tool) =>
      tool.id === hand ? { ...tool, kind: 'pickaxe' } : tool,
    );

    world.swapMap({ kind: 'updated', served: { ...snapshot, tools } });
    await nextTick();

    const [hex] = toolHexes();
    expect(hex.dataset).toMatchObject({ toolId: hand, cell: coordinateKey(near[2]) });
    expect(pictureOf(hex)).toContain(getPrototype('pickaxe').spritePath);
    expect(pictureOf(hex)).not.toBe(before);
    expect(pictureOf(slotOf(hand)!)).toContain('pickaxe');
  });
});

describe('REQ-TOOL-62 the ring and the list of tools', () => {
  it('closes when its id leaves, the hero walks, and the returned id stays in its slot', async () => {
    const { world, hand, near } = await mount();
    const slot = () => host.querySelector(`[data-testid="equip-token-${hand}"]`);
    const target = walkTarget(world);
    ring.takeNext(near[0]);
    await nextTick();
    expect(toolHexes()).toHaveLength(1);
    expect(board.snapshot.value?.reach.size).toBe(0);
    const full = world.snapshot!;
    const tools = full.tools.filter(({ id }) => id !== hand);
    expect(tools).not.toHaveLength(0);

    world.swapMap({ kind: 'updated', served: { ...full, tools } });
    await nextTick();
    expect(toolHexes()).toHaveLength(0);
    expect(slot()).toBeNull();
    expect(board.snapshot.value?.reach.size).toBeGreaterThan(0);

    world.swapMap({ kind: 'updated', served: full });
    await nextTick();
    expect(slot()).not.toBeNull();
    expect(toolHexes()).toHaveLength(0);

    world.swapMap({ kind: 'updated', served: { ...full, tools } });
    await nextTick();
    board.onCellClick(target);
    await vi.waitFor(() => expect(world.heroCell).toMatchObject(target));
    expect(sent).toEqual(['WORLD_MOVE_TO']);
  });

  it('keeps the tool out on its cell when only the other slot changes', async () => {
    const { world, hand, near } = await mount();
    ring.takeNext(near[2]);
    await nextTick();
    const full = world.snapshot!;

    for (const tools of [full.tools.filter(({ id }) => id === hand), full.tools]) {
      world.swapMap({ kind: 'updated', served: { ...full, tools } });
      await nextTick();
      expect(toolHexes()).toHaveLength(1);
      expect(toolHexes()[0].dataset).toMatchObject({
        toolId: hand,
        cell: coordinateKey(near[2]),
      });
    }
  });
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
    expect(sent).toEqual(['WORLD_MOVE_TO']);
  });

  it('REQ-TOOL-52 on again without a reload: the wheel and USE work', async () => {
    await mount();
    await switchRing(false);
    await switchRing(true);

    await wheel();
    await nextTick();
    expect(toolHexes()).toHaveLength(1);
    pressEscape();
    await nextTick();
    expect(useButtons()).toHaveLength(2);
    (useButtons()[1] as HTMLElement).click();
    await nextTick();

    expect(toolHexes()).toHaveLength(1);
  });

  it('REQ-TOOL-53 with a tool out: the hex goes at once and the hero walks', async () => {
    const { world, near } = await mount();
    ring.takeNext(near[0]);
    await nextTick();

    useOverlayStore().openOverlay('settings');
    await switchRing(false);

    expect(toolHexes()).toHaveLength(0);
    expect(useButtons()).toHaveLength(0);
    useOverlayStore().closeTop();
    await switchRing(true);
    expect(toolHexes()).toHaveLength(0);
    await walk(world);
    expect(sent).toEqual(['WORLD_MOVE_TO']);
  });

  it('REQ-TOOL-55 outside dev mode the ring is on, whatever is stored', async () => {
    vi.stubEnv('DEV', false);
    await mount(() => useUiSettingsStore().setToolRingEnabled(false));

    await wheel();
    await nextTick();

    expect(toolHexes()).toHaveLength(1);
    expect(useButtons()).toHaveLength(2);
  });
});
