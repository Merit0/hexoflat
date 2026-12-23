import { heroTokenAt } from '@/test-support/board-fixtures';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, nextTick, shallowReactive, type App, type PropType } from 'vue';
import { i18n } from '@/i18n';
import en from '@/locales/en/ui.json';
import uk from '@/locales/uk/ui.json';
import type { WorldLoadError } from '@/stores/active-map-swap';
import { parseBoardSnapshot, type BoardSnapshot } from '@/services/world/board-snapshot';
import { CONTENT_VERSION } from '@hexoflat/engine/content/content-version';
import { DEFAULT_DROP_CONTEXT } from '@hexoflat/engine/tokens/drop-context';
import GameplayBoardHost from './gameplay-board-host.vue';

const ports = vi.hoisted(() => ({
  stopTool: vi.fn(),
  retryWorldLoad: vi.fn(),
}));
const world = shallowReactive({
  ...ports,
  snapshot: null as BoardSnapshot | null,
  worldLoadError: null as WorldLoadError | null,
});
const snapshotOf = (boardId: string) =>
  parseBoardSnapshot({
    boardId,
    contentVersion: CONTENT_VERSION,
    locationKey: 'camping',
    descriptor: null,
    dropContext: DEFAULT_DROP_CONTEXT,
    tokens: [heroTokenAt({ columnIndex: 2, rowIndex: 1 })],
    cells: [],
    tools: [{ id: 'hand', kind: 'hand' }],
    reach: [],
    engagement: null,
  });
vi.mock('@/stores/world-map-store', () => ({
  useWorldMapStore: () => world,
}));
vi.mock('@/stores/hero-tool-store', () => ({ useHeroToolStore: () => ports }));
vi.mock('./world-map-board.vue', async () => {
  const { defineComponent, h } = await import('vue');
  return {
    default: defineComponent({
      props: { snapshot: { type: Object as PropType<BoardSnapshot | null>, default: null } },
      setup(props) {
        return () =>
          h('canvas', {
            'data-board': 'world',
            'data-board-id': props.snapshot?.boardId,
          });
      },
    }),
  };
});

let app: App;
let host: HTMLDivElement;
const initialLocale = i18n.global.locale.value;
beforeEach(() => {
  vi.clearAllMocks();
  world.worldLoadError = null;
  world.snapshot = null;
  host = document.createElement('div');
  app = createApp(GameplayBoardHost, { stageElement: null }).use(i18n);
  app.mount(host);
});
afterEach(() => {
  app.unmount();
  i18n.global.locale.value = initialLocale;
});

it('shows the connection message and retry for a missing world', async () => {
  i18n.global.locale.value = 'en';
  world.worldLoadError = 'unavailable';
  await nextTick();

  expect(host.querySelector('[role="alert"]')?.textContent).toContain(en.world.loadError);
  host.querySelector<HTMLButtonElement>('[data-testid="world-load-retry"]')?.click();
  expect(ports.retryWorldLoad).toHaveBeenCalledOnce();
});

it.each([
  ['en', en.world],
  ['uk', uk.world],
] as const)('REQ-SAVE-26 shows the hero reset instruction in %s', async (locale, messages) => {
  i18n.global.locale.value = locale;
  world.worldLoadError = 'unsupported-save';
  await nextTick();

  const alert = host.querySelector('[role="alert"]');
  expect(alert?.textContent).toContain(messages.unsupportedSave);
  expect(alert?.textContent).not.toContain(messages.loadError);
});

describe('one active gameplay board', () => {
  it('REQ-WB-1d passes the held snapshot to the world renderer', async () => {
    world.snapshot = snapshotOf('world-1');

    await nextTick();

    expect(host.querySelector('canvas')?.dataset.boardId).toBe('world-1');
  });

  it('clears the active tool when the board changes', async () => {
    world.snapshot = snapshotOf('world-1');
    await nextTick();
    vi.clearAllMocks();

    world.snapshot = snapshotOf('world-2');
    await nextTick();

    expect(ports.stopTool).toHaveBeenCalledOnce();
  });
});
