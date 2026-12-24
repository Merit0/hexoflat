import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, nextTick, type App } from 'vue';
import { createPinia, setActivePinia } from 'pinia';
import { i18n } from '@/i18n';
import { HEXOBJECT_KEYS as K } from '@hexoflat/engine/registry/hexobjects-registry';
import { useHeroInventoryStore } from '@/stores/hero-inventory-store';
import { useUiSettingsStore } from '@/stores/ui-settings-store';
import { useBannerMessageStore } from '@/stores/banner-message-store';
import { applyDelveProjection, delveProjection } from '@/services/delves/delve-projection';
import { requestDelveAccess } from '@/services/dev/delve-access-client';
import SettingsOverlay from './settings-overlay.vue';

vi.mock('@/services/dev/delve-access-client', () => ({ requestDelveAccess: vi.fn() }));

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
