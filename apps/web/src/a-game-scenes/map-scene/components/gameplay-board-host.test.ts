import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, nextTick, shallowReactive, shallowRef, type App, type PropType } from 'vue';
import { i18n } from '@/i18n';
import type { ActiveMapContext } from '@/composables/use-active-map-context';
import en from '@/locales/en/ui.json';
import uk from '@/locales/uk/ui.json';
import type { WorldLoadError } from '@/stores/active-map-swap';
import { parseBoardSnapshot, type BoardSnapshot } from '@/services/world/board-snapshot';
import { CONTENT_VERSION } from '@hexoflat/engine/content/content-version';
import { DEFAULT_DROP_CONTEXT } from '@hexoflat/engine/tokens/drop-context';
import GameplayBoardHost from './gameplay-board-host.vue';

const active = shallowRef<ActiveMapContext>({
  kind: 'world',
  mapId: 'world-1',
  heroPosition: null,
  objectAt: () => null,
});
const disposed: string[] = [];
const ports = vi.hoisted(() => ({
  startWorldLoop: vi.fn(),
  stopWorldLoop: vi.fn(),
  hide: vi.fn(),
  stopTool: vi.fn(),
  cancelLockedAction: vi.fn(),
  retryWorldLoad: vi.fn(),
  stepOnServer: vi.fn(() => Promise.resolve({ ambush: null })),
  engageAmbush: vi.fn(),
}));
const world = shallowReactive({
  ...ports,
  snapshot: null as BoardSnapshot | null,
  worldLoadError: null as WorldLoadError | null,
});
const stepTarget = { columnIndex: 2, rowIndex: 1 };
vi.mock('@/composables/use-active-map-context', () => ({ useActiveMapContext: () => active }));
vi.mock('@/stores/world-map-store', () => ({
  useWorldMapStore: () => world,
}));
vi.mock('@/stores/hero-tool-store', () => ({ useHeroToolStore: () => ports }));
vi.mock('@/stores/hero-store', () => ({ useHeroStore: () => ports }));
vi.mock('@/composables/use-hex-hover-info', () => ({ useHexHoverInfo: () => ports }));
vi.mock('./world-map-board.vue', async () => {
  const { defineComponent, h, onUnmounted } = await import('vue');
  return {
    default: defineComponent({
      props: { snapshot: { type: Object as PropType<BoardSnapshot | null>, default: null } },
      emits: ['step'],
      setup(props, { emit }) {
        onUnmounted(() => disposed.push('world'));
        return () =>
          h('canvas', {
            'data-board': 'world',
            'data-board-id': props.snapshot?.boardId,
            onClick: () => emit('step', stepTarget),
          });
      },
    }),
  };
});
vi.mock('@/components/quest/quest-field-area.vue', async () => {
  const { defineComponent, h, onUnmounted } = await import('vue');
  return {
    default: defineComponent({
      setup() {
        onUnmounted(() => disposed.push('quest'));
        return () => h('canvas', { 'data-board': 'quest' });
      },
    }),
  };
});
vi.mock('./battle/battle-board-area.vue', async () => {
  const { defineComponent, h, onUnmounted } = await import('vue');
  return {
    default: defineComponent({
      setup() {
        onUnmounted(() => disposed.push('battle'));
        return () => h('canvas', { 'data-board': 'battle' });
      },
    }),
  };
});

let app: App;
let host: HTMLDivElement;
const initialLocale = i18n.global.locale.value;
beforeEach(() => {
  vi.clearAllMocks();
  disposed.length = 0;
  world.worldLoadError = null;
  world.snapshot = null;
  active.value = { kind: 'world', mapId: 'world-1', heroPosition: null, objectAt: () => null };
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
    world.snapshot = parseBoardSnapshot({
      boardId: 'world-1',
      contentVersion: CONTENT_VERSION,
      locationKey: 'camping',
      descriptor: null,
      dropContext: DEFAULT_DROP_CONTEXT,
      heroCoordinates: stepTarget,
      worldSeed: 'wb-1d',
      cells: [],
      engagement: null,
    });

    await nextTick();

    expect(host.querySelector('canvas')?.dataset.boardId).toBe('world-1');
  });

  it('REQ-WB-1d sends one server step for a world cell click', () => {
    host.querySelector('canvas')?.click();

    expect(ports.stepOnServer).toHaveBeenCalledExactlyOnceWith(stepTarget);
  });

  it('keeps the active tool through quest movement, chest and pickup snapshots', async () => {
    active.value = { ...active.value, kind: 'quest', mapId: 'treasure-seeker-map' };
    await nextTick();
    vi.clearAllMocks();
    for (let snapshot = 0; snapshot < 3; snapshot++) {
      active.value = { ...active.value, heroPosition: { columnIndex: snapshot, rowIndex: 2 } };
      await nextTick();
    }
    expect(ports.stopTool).not.toHaveBeenCalled();
    expect(ports.cancelLockedAction).not.toHaveBeenCalled();
    expect(disposed).toEqual(['world']);
  });
  it('disposes previous renderers rather than keeping hidden world/quest/battle boards', async () => {
    for (const kind of ['quest', 'battle', 'world'] as const) {
      const previous = active.value.kind;
      active.value = { ...active.value, kind, mapId: kind };
      await nextTick();
      expect(host.querySelectorAll('canvas')).toHaveLength(1);
      expect(host.querySelector('canvas')?.getAttribute('data-board')).toBe(kind);
      expect(disposed).toContain(previous);
    }
  });
  it('clears interaction state and stops background simulation when leaving the world', async () => {
    vi.clearAllMocks();
    active.value = { ...active.value, kind: 'quest' };
    await nextTick();
    expect(ports.stopTool).toHaveBeenCalled();
    expect(ports.hide).toHaveBeenCalled();
    expect(ports.stopWorldLoop).toHaveBeenCalled();
    expect(ports.startWorldLoop).not.toHaveBeenCalled();
  });
});
