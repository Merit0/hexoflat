import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createApp, h, nextTick, type App } from 'vue';
import { createPinia, setActivePinia } from 'pinia';
import type * as BackPools from '@hexoflat/engine/content/back-pools.content';
import type * as ContentMap from '@hexoflat/engine/content/content-map';
import { HexObjectFactory } from '@hexoflat/engine/factory/hex-object-factory';
import { HOLLOW_TREE } from '@hexoflat/engine/token-interaction/harvest-content-test-setup';
import { holdTool } from '@hexoflat/engine/token-interaction/harvest-test-setup';
import { HOLLOW_ROCK } from '@hexoflat/engine/world/back-pool-test-setup';
import type * as EnabledTokenKinds from '@hexoflat/engine/world/enabled-token-kinds';
import { parseCoordinateKey } from '@hexoflat/engine/utils/hex-utils';
import { exploreCells } from '@hexoflat/engine/world/exploration-test-setup';
import { croupierOf } from '@hexoflat/engine/world/game-boards';
import { productionGame } from '@hexoflat/engine/world/game-boards-test-setup';
import { createServerWorldWithoutHero } from '@hexoflat/engine/world/hero-presence-test-setup';
import { NO_GEAR } from '@hexoflat/engine/world/hero-sight-test-setup';
import { withTokensLaidOut } from '@hexoflat/engine/world/token-layout';
import { i18n } from '@/i18n';
import WorldMapBoard from '@/a-game-scenes/map-scene/components/world-map-board.vue';
import { useMapToolRing } from '@/composables/use-map-tool-ring';
import { useHeroInventoryStore } from '@/stores/hero-inventory-store';
import { useWorldMapStore } from '@/stores/world-map-store';
import { fakeInventoryRow, fakeStoreWorld, sentCommands } from '@/test-support/fake-player-server';
import { fakeStandAt, seedFakeSession } from '@/test-support/fake-session';
import type { ToolRing } from '@/tool-ring/tool-ring';

vi.mock('@hexoflat/engine/content/content-map', async (importOriginal) => {
  const original = await importOriginal<typeof ContentMap>();
  const { contentWithHarvest } =
    await import('@hexoflat/engine/token-interaction/harvest-content-test-setup');
  return { ...original, CONTENT: contentWithHarvest(original.CONTENT) };
});
vi.mock('@hexoflat/engine/content/back-pools.content', async (importOriginal) => {
  const { TEST_POOLS } = await import('@hexoflat/engine/world/back-pool-test-setup');
  return { ...(await importOriginal<typeof BackPools>()), BACK_POOLS: TEST_POOLS };
});
vi.mock('@hexoflat/engine/world/enabled-token-kinds', async (importOriginal) => {
  const { kindsWithHarvest } =
    await import('@hexoflat/engine/token-interaction/harvest-content-test-setup');
  return kindsWithHarvest(await importOriginal<typeof EnabledTokenKinds>());
});
vi.mock('@/services/player/player-socket', async () =>
  (await import('@/test-support/fake-player-server')).fakePlayerSocketModule(),
);
vi.mock('@/render/use-hex-board', () => ({ useHexBoard: vi.fn() }));

const HERO = 'hero-1';

let app: App;

afterEach(() => {
  app.unmount();
  localStorage.clear();
});
beforeEach(() => {
  setActivePinia(createPinia());
  seedFakeSession(HERO);
});

type Location = 'silesia' | 'camping';
const ROWS = [
  { kind: HOLLOW_TREE, tool: 'axe', action: 'CUT', text: 'cut', count: 1 },
  { kind: HOLLOW_ROCK, tool: 'pickaxe', action: 'MINE', text: 'mine', count: 2 },
] as const;
const SPOTS = {
  silesia: { cell: '7:4', beside: '8:4' },
  camping: { cell: '7:6', beside: '7:5' },
};

async function toolOver({ kind, tool, count }: (typeof ROWS)[number], location: Location) {
  const cell = parseCoordinateKey(SPOTS[location].cell);
  const beside = parseCoordinateKey(SPOTS[location].beside);
  const game = productionGame();
  const bare = createServerWorldWithoutHero(location, 'board', 'seed', HERO, NO_GEAR, game);
  const board = withTokensLaidOut(bare, 'DRAWN');
  exploreCells(board.map, cell, beside);
  for (let laid = 0; laid < count; laid += 1)
    croupierOf(board.map).placeNewToken(board.map, cell, (id) => HexObjectFactory.create(id, kind));
  const { state } = fakeInventoryRow();
  const toolId = holdTool(state, tool, 'weapon');
  fakeStoreWorld(board);
  fakeStandAt(location, beside);
  const world = useWorldMapStore();
  world.goToLocation(location);
  useHeroInventoryStore().items = [{ ...state.equip.weapon!, slotKey: 'eq:weapon', isNew: false }];
  let ring: ToolRing | undefined;
  const host = document.createElement('div');
  app = createApp({
    setup() {
      ring = useMapToolRing();
      return () =>
        h(WorldMapBoard, { stageElement: null, snapshot: world.snapshot, referenceFrame: null });
    },
  });
  app.use(i18n).mount(host);
  await nextTick();
  ring!.place(toolId, cell);
  await nextTick();
  return {
    toolId,
    laid: () => world.snapshot!.tokens.filter((token) => token.kind === kind),
    button: host.querySelector<HTMLElement>('[data-testid="tool-action-button"]'),
  };
}

it.each(ROWS)('REQ-RT-018 the $tool shows $action and turns one token over', async (row) => {
  const { action, text, count } = row;
  const { button, laid, toolId } = await toolOver(row, 'silesia');
  expect(button!.dataset.action).toBe(action);
  expect(button!.textContent?.trim()).toBe(i18n.global.t(`itemTooltip.capability.${text}`));

  button!.click();
  await vi.waitFor(() => expect(laid()).toHaveLength(count - 1));

  expect(sentCommands.map(({ command }) => command)).toMatchObject([
    { type: 'WORLD_INTERACT', payload: { toolId, targetId: `play:t${count}`, action } },
  ]);
  for (const { options } of laid()) expect(options).toEqual([{ toolId, action }]);
});

it.each(ROWS)('REQ-RT-042 the $tool shows no $action in the camp', async (row) => {
  const { button, laid } = await toolOver(row, 'camping');

  expect(laid()).toHaveLength(row.count);
  expect(button).toBeNull();
});
