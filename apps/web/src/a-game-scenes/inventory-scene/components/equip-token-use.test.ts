import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { computed, createApp, nextTick, type App } from 'vue';
import { createPinia, setActivePinia } from 'pinia';
import { i18n } from '@/i18n';
import { fakeStandIn, seedFakeSession } from '@/test-support/fake-session';
import { useWorldMapStore } from '@/stores/world-map-store';
import { TOOL_RING, type ToolRing } from '@/tool-ring/tool-ring';
import HeroEquipBoard from './hero-equip-board.vue';

vi.mock('@/services/player/player-socket', async () =>
  (await import('@/test-support/fake-player-server')).fakePlayerSocketModule(),
);

const HAND = 'hero-1:hand:shield';
const place = vi.fn();
let app: App;
let host: HTMLElement;

const find = (id: string) => host.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const hand = () => find(`equip-token-${HAND}`)!;
const useButton = () => find(`equip-token-use-button-${HAND}`)!;
const isUseShown = () => useButton().style.display !== 'none';

beforeEach(async () => {
  place.mockClear();
  const pinia = createPinia();
  setActivePinia(pinia);
  seedFakeSession('hero-1');
  fakeStandIn('camping');
  const world = useWorldMapStore();
  world.goToLocation('camping');
  host = document.body.appendChild(document.createElement('div'));
  const ring = { tools: computed(() => world.snapshot?.tools ?? []), place };
  app = createApp(HeroEquipBoard).use(pinia).use(i18n);
  app.provide(TOOL_RING, ring as unknown as ToolRing);
  app.mount(host);
  await nextTick();
});
afterEach(() => {
  app.unmount();
  host.remove();
  vi.restoreAllMocks();
});

const GESTURES = {
  mouse: () => hand().dispatchEvent(new MouseEvent('mouseenter')),
  focus: () => hand().dispatchEvent(new FocusEvent('focusin', { bubbles: true })),
  touch: () => hand().dispatchEvent(new MouseEvent('click', { bubbles: true })),
};

it.each(Object.entries(GESTURES))(
  'REQ-TOOL-34 by %s: the hand shows USE, only USE places it, and Inventory stays open',
  async (_name, gesture) => {
    expect(isUseShown()).toBe(false);
    const button = useButton();
    gesture();
    await nextTick();
    expect(isUseShown()).toBe(true);
    expect(place).not.toHaveBeenCalled();

    useButton().click();
    await nextTick();

    expect(place.mock.calls).toEqual([[HAND]]);
    expect(isUseShown()).toBe(false);
    expect(useButton()).toBe(button);
    expect(hand()).not.toBeNull();
  },
);

it('REQ-TOOL-34 a click on the hand itself places nothing', async () => {
  hand().click();
  hand().click();
  await nextTick();

  expect(place).not.toHaveBeenCalled();
});

it('REQ-TOOL-34 USE stays while the focus moves from the hand to the button', async () => {
  GESTURES.focus();
  await nextTick();
  hand().dispatchEvent(new FocusEvent('focusout', { relatedTarget: useButton() }));
  await nextTick();
  expect(isUseShown()).toBe(true);

  hand().dispatchEvent(new FocusEvent('focusout', { relatedTarget: null }));
  await nextTick();
  expect(isUseShown()).toBe(false);
});
