import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, h, nextTick, ref, type App } from 'vue';
import { apiClient } from '@/api/client';
import { i18n } from '@/i18n';
import DevBoardDiagnosticsTab from './dev-board-diagnostics-tab.vue';

const MAP_A = 'a9491fac-acb9-4658-885a-2cdc5516285f';
const MAP_B = '7559a980-5940-4297-a0db-e15321086ed9';
const HASH = 'a'.repeat(64);
const available = {
  status: 'AVAILABLE',
  mapId: MAP_B,
  generation: {
    recipeId: 'delve-cave',
    recipeVersion: 1,
    pipelineVersion: 3,
    hash: HASH,
    tracedCells: 143,
    attempts: [
      {
        attempt: 0,
        outcome: 'rejected',
        fallback: false,
        check: 'required',
        code: 'REQUIRED_RULE_SHORT',
      },
      { attempt: 1, outcome: 'accepted', fallback: true },
    ],
  },
};

describe('the server board diagnostics tab', () => {
  const mapId = ref(MAP_A);
  let app: App;
  let host: HTMLElement;

  const element = (id: string) => host.querySelector<HTMLElement>(`[data-testid="${id}"]`);

  beforeEach(() => {
    mapId.value = MAP_A;
    host = document.createElement('div');
    app = createApp({ render: () => h(DevBoardDiagnosticsTab, { mapId: mapId.value }) }).use(i18n);
  });

  afterEach(() => {
    app.unmount();
    vi.restoreAllMocks();
  });

  it('renders the held board hash and attempt outcomes, discarding a late result for another board', async () => {
    const first = Promise.withResolvers<unknown>();
    const get = vi
      .spyOn(apiClient, 'get')
      .mockReturnValueOnce(first.promise)
      .mockResolvedValueOnce(available);
    app.mount(host);
    expect(get).toHaveBeenCalledWith(`/player/dev/board-diagnostics/${MAP_A}`);

    mapId.value = MAP_B;
    await vi.waitFor(() => expect(element('dev-board-diagnostics-hash')?.textContent).toBe(HASH));
    expect(get).toHaveBeenLastCalledWith(`/player/dev/board-diagnostics/${MAP_B}`);
    expect(element('dev-board-diagnostics-map-id')?.textContent).toBe(MAP_B);
    expect(element('dev-board-diagnostics-attempts')?.textContent).toMatch(
      /(Required rule fell short|Обов’язкове правило виконано частково)/,
    );
    expect(element('dev-board-diagnostics-attempts')?.textContent).toMatch(/(Fallback|Резервна)/);
    first.resolve({ status: 'UNAVAILABLE', mapId: MAP_A });
    await nextTick();
    expect(element('dev-board-diagnostics-hash')?.textContent).toBe(HASH);
  });

  it('retries a failed read and reports when a legacy board has no saved trace', async () => {
    vi.spyOn(apiClient, 'get')
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ status: 'UNAVAILABLE', mapId: MAP_A });
    app.mount(host);
    await vi.waitFor(() => expect(element('dev-board-diagnostics-retry')).not.toBeNull());
    element('dev-board-diagnostics-retry')!.click();
    await vi.waitFor(() => expect(element('dev-board-diagnostics-unavailable')).not.toBeNull());
    expect(element('dev-board-diagnostics-hash')).toBeNull();
  });
});
