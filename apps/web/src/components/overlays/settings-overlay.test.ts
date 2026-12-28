import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, h, nextTick, type App } from 'vue';
import { createPinia, setActivePinia } from 'pinia';
import { withTokensLaidOut, type DrawnTokenChoice } from '@hexoflat/engine/world/token-layout';
import { productionGame } from '@hexoflat/engine/world/game-boards-test-setup';
import { createServerWorldWithoutHero } from '@hexoflat/engine/world/hero-presence-test-setup';
import { NO_GEAR } from '@hexoflat/engine/world/hero-sight-test-setup';
import { i18n } from '@/i18n';
import { apiClient } from '@/api/client';
import WorldMapBoard from '@/a-game-scenes/map-scene/components/world-map-board.vue';
import { useMapToolRing } from '@/composables/use-map-tool-ring';
import { resetInventorySession } from '@/services/inventory/inventory-session';
import { applyPortalProjection } from '@/services/world/portal-projection';
import { useHeroStore } from '@/stores/hero-store';
import { useWorldMapStore } from '@/stores/world-map-store';
import { fakeProgressRow, fakeStoreWorld, sentCommands } from '@/test-support/fake-player-server';
import { fakeStandAt, seedFakeSession } from '@/test-support/fake-session';
import type { ToolRing } from '@/tool-ring/tool-ring';
import { HEXOBJECT_KEYS as K } from '@hexoflat/engine/registry/hexobjects-registry';
import { useHeroInventoryStore } from '@/stores/hero-inventory-store';
import { useUiSettingsStore } from '@/stores/ui-settings-store';
import { useBannerMessageStore } from '@/stores/banner-message-store';
import { applyDelveProjection, delveProjection } from '@/services/delves/delve-projection';
import { requestDelveAccess } from '@/services/dev/delve-access-client';
import SettingsOverlay from './settings-overlay.vue';

vi.mock('@/services/dev/delve-access-client', () => ({ requestDelveAccess: vi.fn() }));

vi.mock('@/services/player/player-socket', async () =>
  (await import('@/test-support/fake-player-server')).fakePlayerSocketModule(),
);
vi.mock('@/render/use-hex-board', () => ({ useHexBoard: vi.fn() }));

let app: App;
let host: HTMLElement;

const button = () =>
  host.querySelector<HTMLButtonElement>('[data-testid="settings-dev-add-coins-button"]')!;

describe('settings overlay: dev actions', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    vi.mocked(requestDelveAccess).mockResolvedValue({ blocked: false, blockedEntrances: [] });
    const pinia = createPinia();
    setActivePinia(pinia);
    localStorage.clear();
    useHeroInventoryStore().hydrate();
    useBannerMessageStore().clearMessage();
    host = document.createElement('div');
    document.body.appendChild(host);
    app = createApp(SettingsOverlay).use(pinia).use(i18n);
    app.mount(host);
    await nextTick();
  });
  afterEach(() => {
    app.unmount();
    applyDelveProjection({});
    host.remove();
    vi.unstubAllGlobals();
  });

  it('changes delve access for the selected map', async () => {
    const selector = () =>
      host.querySelector<HTMLSelectElement>('[data-testid="settings-dev-delve-map-select"]')!;
    await vi.waitFor(() => expect(selector()).toBeTruthy());
    selector().value = 'silesia-north';
    selector().dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect(requestDelveAccess).toHaveBeenLastCalledWith('silesia-north'));

    vi.mocked(requestDelveAccess).mockResolvedValue({ blocked: true, blockedEntrances: [] });
    const toggle = () =>
      host.querySelector<HTMLInputElement>(
        '[data-testid="settings-dev-block-delve-map-checkbox"]',
      )!;
    await vi.waitFor(() => expect(toggle()).toBeTruthy());
    toggle().click();
    await vi.waitFor(() => expect(toggle().checked).toBe(true));
    expect(requestDelveAccess).toHaveBeenLastCalledWith('silesia-north', {
      blocked: true,
    });
  });

  it('clears the unavailable marker right after the entrance is unblocked', async () => {
    const id = 'silesia.10:3';
    const entrance = { status: 'CLOSED', closedUntilDay: 4, recommendedCapacity: 110 } as const;
    applyDelveProjection({ delveEntrances: { [id]: { ...entrance, blocked: true } } });
    vi.mocked(requestDelveAccess).mockResolvedValue({ blocked: false, blockedEntrances: [id] });

    const toggle = () =>
      host.querySelector<HTMLInputElement>(
        `[data-testid="settings-dev-block-delve-entrance-${id}-checkbox"]`,
      )!;
    await vi.waitFor(() => expect(toggle()?.checked).toBe(true));
    vi.mocked(requestDelveAccess).mockResolvedValue({ blocked: false, blockedEntrances: [] });
    toggle().click();

    await vi.waitFor(() => expect(delveProjection.value[id]).toEqual(entrance));
  });

  it('has a button that says what it does', () => {
    expect(button().textContent).toContain('500');
  });

  it('REQ-RETURN-001 adds ten scrolls to the bag through the dev button', () => {
    const inventory = useHeroInventoryStore();
    host
      .querySelector<HTMLButtonElement>('[data-testid="settings-dev-add-scrolls-button"]')!
      .click();
    expect(inventory.countItem(K.HERO_PORTAL)).toBe(10);
  });

  it('adds 500 coins on every click, into one stack', () => {
    const inventory = useHeroInventoryStore();
    button().click();
    expect(inventory.countItem(K.COINS)).toBe(500);
    button().click();
    expect(inventory.countItem(K.COINS)).toBe(1000);
    expect(inventory.items.filter((item) => item.key === K.COINS)).toHaveLength(1);
  });

  it('says so instead of adding coins the bag cannot carry', () => {
    const inventory = useHeroInventoryStore();
    inventory.carryCapacityKg = inventory.carriedWeightKg;
    button().click();
    expect(inventory.countItem(K.COINS)).toBe(0);
    expect(useBannerMessageStore().text).toBeTruthy();
  });
});

describe('REQ-TOOL-55 the tool ring toggle', () => {
  const toggle = () =>
    host.querySelector<HTMLInputElement>('[data-testid="settings-tool-ring-checkbox"]');

  function mountSettings() {
    vi.mocked(requestDelveAccess).mockResolvedValue({ blocked: false, blockedEntrances: [] });
    localStorage.clear();
    const pinia = createPinia();
    setActivePinia(pinia);
    host = document.body.appendChild(document.createElement('div'));
    app = createApp(SettingsOverlay).use(pinia).use(i18n);
    app.mount(host);
  }
  afterEach(() => {
    app.unmount();
    host.remove();
    vi.unstubAllEnvs();
  });

  it('is on by default, switches the stored choice and follows it back', async () => {
    mountSettings();
    const settings = useUiSettingsStore();
    expect(toggle()!.checked).toBe(true);

    toggle()!.click();
    await nextTick();
    expect(settings.toolRingEnabled).toBe(false);
    expect(toggle()!.checked).toBe(false);

    settings.setToolRingEnabled(true);
    await nextTick();
    expect(toggle()!.checked).toBe(true);
  });

  it('is not shown outside dev mode', () => {
    vi.stubEnv('DEV', false);
    mountSettings();

    expect(toggle()).toBeNull();
  });
});

describe('the portal toggle', () => {
  const HERO = 'hero-1';
  const HAND = `${HERO}:hand:weapon`;
  const CAMP_PORTAL = { columnIndex: 7, rowIndex: 4 };
  const BESIDE_PORTAL = { columnIndex: 7, rowIndex: 5 };
  let ring: ToolRing;
  let world: ReturnType<typeof useWorldMapStore>;

  const toggle = () =>
    host.querySelector<HTMLInputElement>('[data-testid="settings-portals-checkbox"]')!;
  const enterButton = () => host.querySelector('[data-testid="tool-action-button"]');
  const alertText = () => useBannerMessageStore().text;

  function serveCamp(choice: DrawnTokenChoice): void {
    const camp = createServerWorldWithoutHero(
      'camping',
      'camping-board',
      'seed',
      HERO,
      NO_GEAR,
      productionGame(),
    );
    fakeStoreWorld(withTokensLaidOut(camp, choice));
    fakeStandAt('camping', BESIDE_PORTAL);
  }

  function holdNextSnapshot(): () => void {
    let release = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const load = vi.mocked(apiClient.get).getMockImplementation()!;
    vi.mocked(apiClient.get).mockImplementationOnce(async (path) => {
      await gate;
      return load(path);
    });
    return release;
  }

  beforeEach(async () => {
    vi.stubEnv('DEV', false);
    localStorage.clear();
    const pinia = createPinia();
    setActivePinia(pinia);
    seedFakeSession(HERO);
    serveCamp('DRAWN');
    world = useWorldMapStore();
    world.goToLocation('camping');
    vi.mocked(apiClient.get).mockClear();
    host = document.body.appendChild(document.createElement('div'));
    app = createApp({
      setup() {
        ring = useMapToolRing();
        return () => [
          h(WorldMapBoard, { stageElement: null, snapshot: world.snapshot, referenceFrame: null }),
          h(SettingsOverlay),
        ];
      },
    });
    app.use(pinia).use(i18n).mount(host);
    await nextTick();
  });
  afterEach(() => {
    app.unmount();
    host.remove();
    resetInventorySession();
    applyPortalProjection({});
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('REQ-GATE-048 is visible without isDev and shows ON for a missing value', () => {
    expect(fakeProgressRow().state.portals).toBeUndefined();
    expect(toggle().checked).toBe(true);
    expect(toggle().closest('label')!.textContent).toContain(i18n.global.t('settings.portals'));
  });

  it('REQ-GATE-048 shows OFF when the server progress says OFF', async () => {
    fakeProgressRow().state.portals = 'OFF';

    fakeStandAt('camping', BESIDE_PORTAL);
    await nextTick();

    expect(toggle().checked).toBe(false);
  });

  it('REQ-GATE-049 one click sends one command and then loads one snapshot', async () => {
    const before = world.snapshot;

    toggle().click();
    await vi.waitFor(() => expect(world.snapshot).not.toBe(before));
    await vi.waitFor(() => expect(toggle().disabled).toBe(false));

    expect(sentCommands.map(({ command }) => command)).toEqual([
      { type: 'SWITCH_PORTALS', payload: { heroId: HERO, portals: 'OFF' } },
    ]);
    expect(apiClient.get).toHaveBeenCalledTimes(1);
    expect(toggle().checked).toBe(false);
    expect(alertText()).toBeNull();
  });

  it('REQ-GATE-049 the toggle is locked until the new snapshot arrives', async () => {
    const releaseSnapshot = holdNextSnapshot();

    toggle().click();
    toggle().click();
    await vi.waitFor(() => expect(apiClient.get).toHaveBeenCalledTimes(1));
    const lockedWhileWaiting = toggle().disabled;
    releaseSnapshot();
    await vi.waitFor(() => expect(toggle().disabled).toBe(false));

    expect(lockedWhileWaiting).toBe(true);
    expect(sentCommands).toHaveLength(1);
  });

  it('REQ-GATE-049 the toggle is locked while the hero walks', async () => {
    useHeroStore().isHeroMoving = true;
    await nextTick();

    expect(toggle().disabled).toBe(true);
  });

  it('REQ-GATE-049 the toggle is locked while no hero is loaded', async () => {
    world.clearAllWorlds();
    await nextTick();

    expect(toggle().disabled).toBe(true);
  });

  it('REQ-GATE-050 a refusal shows the alert and keeps the value of the server', async () => {
    fakeProgressRow().revision += 1;

    toggle().click();
    await vi.waitFor(() => expect(alertText()).toContain('REVISION_CONFLICT'));

    expect(apiClient.get).not.toHaveBeenCalled();
    expect(toggle().checked).toBe(true);
  });

  it('REQ-GATE-050 a missing snapshot shows the alert and the saved value', async () => {
    vi.mocked(apiClient.get).mockRejectedValueOnce(new Error('offline'));
    const before = world.snapshot;

    toggle().click();
    await vi.waitFor(() => expect(alertText()).toBe(i18n.global.t('moveBlocked.refused')));

    expect(world.snapshot).toBe(before);
    expect(toggle().checked).toBe(false);
  });

  it('REQ-GATE-051 OFF takes ENTER away and the ring stays open', async () => {
    ring.place(HAND);
    ring.aim(CAMP_PORTAL);
    serveCamp('REPLACEMENT');
    await nextTick();
    const enterBefore = enterButton();

    toggle().click();
    await vi.waitFor(() => expect(enterButton()).toBeNull());

    expect(enterBefore).not.toBeNull();
    expect(ring.shown.value).toEqual({ toolId: HAND, cell: CAMP_PORTAL });
  });
});
