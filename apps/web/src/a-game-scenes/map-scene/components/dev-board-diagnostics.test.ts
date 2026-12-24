import { heroTokenAt } from '@/test-support/board-fixtures';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, h, nextTick, ref, type App } from 'vue';
import { createPinia } from 'pinia';
import { useDevBoardPanelStore } from '@/stores/dev-board-panel-store';
import { useWorldMapStore } from '@/stores/world-map-store';
import { CONTENT_VERSION } from '@hexoflat/engine/content/content-version';
import { DEFAULT_DROP_CONTEXT } from '@hexoflat/engine/tokens/drop-context';
import { parseBoardSnapshot } from '@/services/world/board-snapshot';
import { apiClient } from '@/api/client';
import { i18n } from '@/i18n';
import { DevBoardPanel } from './dev-board-bridge';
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

  it('REQ-DEV-BOARD-01 measures cells and reach only for the held board ID', async () => {
    const pinia = createPinia();
    const world = useWorldMapStore(pinia);
    useDevBoardPanelStore(pinia).isCollapsed = false;
    const origin = { columnIndex: 0, rowIndex: 1 };
    const target = { columnIndex: 1, rowIndex: 1 };
    const ground = {
      kind: 'revealed',
      cellType: 'ground',
      mapConnector: null,
      background: '/ground.png',
    } as const;
    world.currentMapId = MAP_A;
    world.snapshot = parseBoardSnapshot({
      boardId: MAP_B,
      locationKey: 'camping',
      contentVersion: CONTENT_VERSION,
      descriptor: null,
      engagement: null,
      dropContext: DEFAULT_DROP_CONTEXT,
      tokens: [heroTokenAt(origin)],
      cells: [
        { ...ground, coordinates: origin },
        { ...ground, coordinates: target },
        { kind: 'hidden', coordinates: { columnIndex: 2, rowIndex: 1 } },
      ],
      tools: [{ id: 'hand', kind: 'hand', slot: 'weapon' }],
      reach: [{ at: target, via: origin, steps: 1, cost: 1 }],
    });
    app = createApp(DevBoardPanel).use(pinia).use(i18n);
    app.mount(host);
    expect(host.querySelector('[data-testid="dev-measurements"]')).toBeNull();

    world.currentMapId = MAP_B;
    await nextTick();

    const values = host.querySelectorAll('[data-testid="dev-measurements"] dd');
    expect(Array.from(values, ({ textContent }) => textContent)).toEqual(['3', '2', '1', '1']);
  });
});
