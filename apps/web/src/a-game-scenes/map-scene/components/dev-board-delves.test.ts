import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, nextTick, type App } from 'vue';
import { createPinia } from 'pinia';
import { simulateDelves } from '@hexoflat/engine/delves/simulate-delves';
import { i18n } from '@/i18n';
import { applyDelveProjection } from '@/services/delves/delve-projection';
import type {
  DelveSimulationReply,
  DelveSimulationRequest,
} from '@/services/dev/delve-simulation.types';
import { DevBoardPanel } from './dev-board-bridge';

vi.mock('@/stores/world-map-store', () => ({
  useWorldMapStore: () => ({ currentLocationKey: 'cave', snapshot: null }),
}));
vi.mock('@/stores/static-board-editor-store', () => ({ useStaticBoardEditorStore: () => ({}) }));
vi.mock('./dev-board-model-tab.vue', () => ({ default: { render: () => null } }));

const jobs: TestWorker[] = [];

class TestWorker {
  readonly postMessage = vi.fn<(request: DelveSimulationRequest) => void>();
  readonly terminate = vi.fn();
  onmessage: ((event: MessageEvent<DelveSimulationReply>) => void) | null = null;

  constructor() {
    jobs.push(this);
  }

  reply(data: DelveSimulationReply) {
    this.onmessage?.(new MessageEvent('message', { data }));
  }
}

let app: App;
let host: HTMLElement;

function element<T extends HTMLElement = HTMLElement>(id: string) {
  return host.querySelector<T>(`[data-testid="${id}"]`)!;
}

async function click(id: string) {
  element(id).click();
  await nextTick();
}

async function select(id: string, value: string) {
  const input = element<HTMLSelectElement>(id);
  input.value = value;
  input.dispatchEvent(new Event('change'));
  await nextTick();
}

async function openDelves() {
  app = createApp(DevBoardPanel).use(createPinia()).use(i18n);
  app.mount(host);
  await click('dev-board-panel-collapse-toggle');
  expect(jobs).toHaveLength(0);
  await click('dev-board-delves-tab');
  await vi.waitFor(() => expect(jobs).toHaveLength(1));
}

describe('the dev board delves tab', () => {
  beforeEach(() => {
    jobs.length = 0;
    vi.stubGlobal('Worker', TestWorker);
    localStorage.removeItem('hexoflat:dev-board-panel:collapsed');
    i18n.global.locale.value = 'uk';
    applyDelveProjection({
      delveEntrances: {
        'silesia-north.13-11': { status: 'OPEN', inside: true, recommendedCapacity: 130 },
      },
    });
    host = document.createElement('div');
    document.body.append(host);
  });

  afterEach(() => {
    app.unmount();
    host.remove();
    applyDelveProjection({});
    vi.unstubAllGlobals();
    localStorage.removeItem('hexoflat:dev-board-panel:collapsed');
  });

  it.skip('REQ-DEV-BOARD-03 opens with the held entrance and displays the worker results for the chosen seed count @needs-tokens:drawn', async () => {
    await openDelves();
    expect(element('dev-board-delves-tab').textContent?.trim()).toBe('Походи');
    expect(element<HTMLSelectElement>('dev-delves-profile').value).toBe('silesia-cave-west');
    expect(jobs[0].postMessage).toHaveBeenCalledWith({
      profileId: 'silesia-cave-west',
      seeds: 100,
    });

    await select('dev-delves-seeds', '500');
    expect(jobs[0].terminate).toHaveBeenCalledOnce();
    expect(jobs[1].postMessage).toHaveBeenCalledWith({
      profileId: 'silesia-cave-west',
      seeds: 500,
    });

    const report = simulateDelves('silesia-cave-west', { seeds: 2 });
    jobs[0].reply({ ok: true, report });
    await nextTick();
    expect(element('dev-delves-level-results')).toBeNull();

    jobs[1].reply({ ok: true, report });
    await nextTick();
    expect(element('dev-delves-level-results').querySelectorAll('tbody tr')).toHaveLength(3);
    expect(element('dev-delves-summary').textContent).toContain(
      `${report.current.recommendedCapacity} → ${report.proposal.recommendedCapacity}`,
    );
    i18n.global.locale.value = 'en';
    await nextTick();
    expect(element('dev-board-delves-tab').textContent?.trim()).toBe('Delves');
  });

  it('lets a manual profile retry after an error and stops the worker on tab change', async () => {
    await openDelves();
    await select('dev-delves-profile', 'silesia-cave-south');
    expect(jobs[1].postMessage).toHaveBeenCalledWith({
      profileId: 'silesia-cave-south',
      seeds: 100,
    });
    jobs[1].reply({ ok: false });
    await nextTick();
    expect(element('dev-delves-retry')).not.toBeNull();
    await click('dev-delves-retry');
    expect(jobs[2].postMessage).toHaveBeenCalledWith({
      profileId: 'silesia-cave-south',
      seeds: 100,
    });
    applyDelveProjection({
      delveEntrances: {
        'silesia.10-3': { status: 'OPEN', inside: true, recommendedCapacity: 110 },
      },
    });
    await nextTick();
    expect(jobs[2].terminate).toHaveBeenCalledOnce();
    expect(jobs[3].postMessage).toHaveBeenCalledWith({
      profileId: 'silesia-cave-north',
      seeds: 100,
    });

    await click('dev-board-tab');
    expect(jobs[3].terminate).toHaveBeenCalledOnce();
    expect(element('dev-delves-tab')).toBeNull();
  });
});
