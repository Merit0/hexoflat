import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createApp, h, nextTick, type App } from 'vue';
import { createPinia, setActivePinia } from 'pinia';
import { campObjectSpots } from '@hexoflat/engine/content/boards/camp-object-spot';
import { CAMP_CHEST_ITEMS } from '@hexoflat/engine/inventory/stash-constants';
import { HEXOBJECT_KEYS } from '@hexoflat/engine/registry/hexobjects-registry';
import { getHexNeighbors } from '@hexoflat/engine/utils/hex-utils';
import { productionGame } from '@hexoflat/engine/world/game-boards-test-setup';
import { createServerWorldWithoutHero } from '@hexoflat/engine/world/hero-presence-test-setup';
import { NO_GEAR } from '@hexoflat/engine/world/hero-sight-test-setup';
import { withTokensLaidOut } from '@hexoflat/engine/world/token-layout';
import { i18n } from '@/i18n';
import WorldMapBoard from '@/a-game-scenes/map-scene/components/world-map-board.vue';
import { isHeroBoardOpen } from '@/composables/use-hero-board-collapse';
import { useMapToolRing } from '@/composables/use-map-tool-ring';
import { inventorySession } from '@/services/inventory/inventory-session';
import { useBannerMessageStore } from '@/stores/banner-message-store';
import { useHeroStashStore } from '@/stores/hero-stash-store';
import { useWorldMapStore } from '@/stores/world-map-store';
import { fakeStoreWorld, sentCommands } from '@/test-support/fake-player-server';
import { fakeStandAt, seedFakeSession } from '@/test-support/fake-session';
import type { ToolRing } from '@/tool-ring/tool-ring';

vi.mock('@/services/player/player-socket', async () =>
  (await import('@/test-support/fake-player-server')).fakePlayerSocketModule(),
);
vi.mock('@/render/use-hex-board', () => ({ useHexBoard: vi.fn() }));

const HERO = 'hero-1';
const HAND = `${HERO}:hand:weapon`;
const [CHEST] = campObjectSpots(HEXOBJECT_KEYS.STASH_CHEST);

let app: App;
let host: HTMLElement;
let ring: ToolRing;

const button = () => host.querySelector<HTMLElement>('[data-testid="tool-action-button"]');
const sentTypes = () => sentCommands.map(({ command }) => command.type);

async function openByHand(): Promise<void> {
  ring.place(HAND);
  ring.aim(CHEST);
  await nextTick();
  expect(button()?.dataset.action).toBe('OPEN');
  expect(button()?.textContent?.trim()).toBe(i18n.global.t('itemTooltip.capability.open'));
  button()!.click();
}

beforeEach(async () => {
  const pinia = createPinia();
  setActivePinia(pinia);
  seedFakeSession(HERO);
  inventorySession.claimedRewards = [];
  isHeroBoardOpen.value = false;
  const bare = createServerWorldWithoutHero(
    'camping',
    'camp',
    'seed',
    HERO,
    NO_GEAR,
    productionGame(),
  );
  fakeStoreWorld(withTokensLaidOut(bare, 'DRAWN'));
  fakeStandAt('camping', getHexNeighbors(CHEST)[0]);
  const world = useWorldMapStore();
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

it('REQ-CAMP-OBJECT-004 the first OPEN gives the camp gear once and shows the stash', async () => {
  const stash = useHeroStashStore();

  await openByHand();
  await vi.waitFor(() => expect(stash.isOpen).toBe(true));

  expect(isHeroBoardOpen.value).toBe(true);
  expect(stash.chests).toBe(1);
  expect(stash.ownedCells.flatMap((cell) => cell?.key ?? [])).toEqual([...CAMP_CHEST_ITEMS]);
  expect(button()).toBeNull();

  stash.close();
  await vi.waitFor(async () => openByHand());
  await vi.waitFor(() => expect(stash.isOpen).toBe(true));

  expect(sentTypes().filter((type) => type === 'WORLD_INTERACT')).toHaveLength(2);
  expect(sentTypes().filter((type) => type === 'CLAIM_CAMP_CHEST')).toHaveLength(1);
});

it('REQ-CAMP-OBJECT-005 a refused OPEN shows a message and no stash', async () => {
  const stash = useHeroStashStore();
  ring.place(HAND);
  ring.aim(CHEST);
  await nextTick();
  fakeStandAt('camping', { columnIndex: CHEST.columnIndex + 2, rowIndex: CHEST.rowIndex });

  button()!.click();
  await vi.waitFor(() => expect(useBannerMessageStore().text).not.toBeNull());

  expect(stash.isOpen).toBe(false);
  expect(sentTypes()).not.toContain('CLAIM_CAMP_CHEST');
});
