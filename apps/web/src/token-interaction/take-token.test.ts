import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createApp, h, nextTick, type App } from 'vue';
import { createPinia, setActivePinia } from 'pinia';
import type * as ContentMap from '@hexoflat/engine/content/content-map';
import { HexObjectFactory } from '@hexoflat/engine/factory/hex-object-factory';
import type * as EnabledTokenKinds from '@hexoflat/engine/world/enabled-token-kinds';
import { croupierOf } from '@hexoflat/engine/world/game-boards';
import { productionGame } from '@hexoflat/engine/world/game-boards-test-setup';
import { createServerWorldWithoutHero } from '@hexoflat/engine/world/hero-presence-test-setup';
import { NO_GEAR } from '@hexoflat/engine/world/hero-sight-test-setup';
import { flipToken } from '@hexoflat/engine/world/token-flip';
import { withTokensLaidOut } from '@hexoflat/engine/world/token-layout';
import { i18n } from '@/i18n';
import WorldMapBoard from '@/a-game-scenes/map-scene/components/world-map-board.vue';
import { useMapToolRing } from '@/composables/use-map-tool-ring';
import { useWorldMapStore } from '@/stores/world-map-store';
import { fakeStoreWorld, sentCommands } from '@/test-support/fake-player-server';
import { fakeStandAt, seedFakeSession } from '@/test-support/fake-session';
import type { ToolRing } from '@/tool-ring/tool-ring';

vi.mock('@hexoflat/engine/content/content-map', async (importOriginal) => {
  const original = await importOriginal<typeof ContentMap>();
  const { contentWithTwoSides } = await import('@hexoflat/engine/world/two-sided-test-setup');
  return { ...original, CONTENT: contentWithTwoSides(original.CONTENT) };
});
vi.mock('@hexoflat/engine/world/enabled-token-kinds', async (importOriginal) => {
  const { kindsWithItems } = await import('@hexoflat/engine/world/two-sided-test-setup');
  return kindsWithItems(await importOriginal<typeof EnabledTokenKinds>());
});
vi.mock('@/services/player/player-socket', async () =>
  (await import('@/test-support/fake-player-server')).fakePlayerSocketModule(),
);
vi.mock('@/render/use-hex-board', () => ({ useHexBoard: vi.fn() }));

const HERO = 'hero-1';
const BOULDERS = { columnIndex: 7, rowIndex: 6 };
const BESIDE = { columnIndex: 7, rowIndex: 5 };

let app: App;
let host: HTMLElement;
let ring: ToolRing;
let world: ReturnType<typeof useWorldMapStore>;

const button = () => host.querySelector<HTMLElement>('[data-testid="tool-action-button"]');
const boulders = () => world.snapshot!.tokens.filter(({ kind }) => kind === 'boulder');

beforeEach(async () => {
  const pinia = createPinia();
  setActivePinia(pinia);
  seedFakeSession(HERO);
  const game = productionGame();
  const board = createServerWorldWithoutHero('camping', 'camp', 'seed', HERO, NO_GEAR, game);
  const camp = withTokensLaidOut(board, 'DRAWN');
  for (let count = 0; count < 2; count += 1)
    croupierOf(camp.map).placeNewToken(camp.map, BOULDERS, (id) =>
      HexObjectFactory.create(id, 'boulder'),
    );
  flipToken(camp.map, 'play:t2');
  fakeStoreWorld(camp);
  fakeStandAt('camping', BESIDE);
  world = useWorldMapStore();
  world.goToLocation('camping');
  host = document.createElement('div');
  app = createApp({
    setup() {
      ring = useMapToolRing();
      return () =>
        h(WorldMapBoard, { stageElement: null, snapshot: world.snapshot, referenceFrame: null });
    },
  });
  app.use(pinia).use(i18n).mount(host);
  await nextTick();
});

afterEach(() => {
  app.unmount();
  localStorage.clear();
});

it('REQ-TS-020 REQ-TS-027 the hand takes the shown item and finds no action on the next boulder', async () => {
  ring.place(`${HERO}:hand:weapon`);
  ring.aim(BOULDERS);
  await nextTick();
  expect(button()?.dataset.action).toBe('TAKE');
  expect(button()?.textContent?.trim()).toBe(i18n.global.t('itemTooltip.capability.pickup'));

  button()!.click();
  await vi.waitFor(() => expect(boulders()).toHaveLength(1));
  await nextTick();

  expect(sentCommands.map(({ command }) => command)).toMatchObject([
    { type: 'WORLD_INTERACT', payload: { targetId: 'play:t2', action: 'TAKE' } },
  ]);
  expect(boulders()).toMatchObject([{ id: 'play:t1', face: 'FRONT', options: [] }]);
  expect(button()).toBeNull();
});
