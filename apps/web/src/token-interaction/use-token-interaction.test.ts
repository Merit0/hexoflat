import { useHeroInventoryStore } from '@/stores/hero-inventory-store';
import { mintItem, emptyInventoryState } from '@hexoflat/engine/inventory/inventory-state';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, h, nextTick, watch, type App } from 'vue';
import { createPinia, setActivePinia } from 'pinia';
import { EHexActionType } from '@hexoflat/engine/enums/hex-action-type';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import type { LocationKey } from '@hexoflat/engine/registry/location-key';
import * as interaction from '@hexoflat/engine/token-interaction/interact';
import { refuse } from '@hexoflat/engine/world/change-board';
import type { GameBoards } from '@hexoflat/engine/world/game-boards';
import { productionGame } from '@hexoflat/engine/world/game-boards-test-setup';
import { createServerWorldWithoutHero } from '@hexoflat/engine/world/hero-presence-test-setup';
import { NO_GEAR } from '@hexoflat/engine/world/hero-sight-test-setup';
import { withTokensLaidOut } from '@hexoflat/engine/world/token-layout';
import { i18n } from '@/i18n';
import WorldMapBoard from '@/a-game-scenes/map-scene/components/world-map-board.vue';
import { useMapToolRing } from '@/composables/use-map-tool-ring';
import { routeToLocation } from '@/services/world/location-navigator';
import type { BoardSnapshot } from '@/services/world/board-snapshot';
import { useBannerMessageStore } from '@/stores/banner-message-store';
import { useWorldMapStore } from '@/stores/world-map-store';
import { fakePlaceHero, fakeStoreWorld, sentCommands } from '@/test-support/fake-player-server';
import { fakeStandAt, seedFakeSession } from '@/test-support/fake-session';
import type { ToolRing } from '@/tool-ring/tool-ring';

vi.mock('@/services/player/player-socket', async () =>
  (await import('@/test-support/fake-player-server')).fakePlayerSocketModule(),
);
vi.mock('@hexoflat/engine/token-interaction/interact', async (importOriginal) => {
  const original = await importOriginal<typeof interaction>();
  return { ...original, interact: vi.fn(original.interact) };
});
vi.mock('@/services/world/location-navigator', () => ({ routeToLocation: vi.fn() }));
const renderer = vi.hoisted(() => ({}) as { snapshot: { readonly value: BoardSnapshot | null } });
vi.mock('@/render/use-hex-board', () => ({
  useHexBoard: (options: typeof renderer) => Object.assign(renderer, options),
}));

const HERO = 'hero-1';
const HAND = `${HERO}:hand:weapon`;
const CAMP_PORTAL = { columnIndex: 7, rowIndex: 4 };
const BESIDE_PORTAL = { columnIndex: 7, rowIndex: 5 };
const FREE_CELL = { columnIndex: 7, rowIndex: 6 };
const FAR_FROM_PORTAL = { columnIndex: 9, rowIndex: 7 };

let app: App;
let host: HTMLElement;
let ring: ToolRing;
let world: ReturnType<typeof useWorldMapStore>;

const enterButton = () => host.querySelector<HTMLElement>('[data-testid="tool-action-button"]');
const toolHex = () => host.querySelector('[data-testid="tool-hex-tile"]');

function layTokensOn(locationKey: LocationKey, game: GameBoards): void {
  const board = createServerWorldWithoutHero(
    locationKey,
    `${locationKey}-board`,
    'seed',
    HERO,
    NO_GEAR,
    game,
  );
  fakeStoreWorld(withTokensLaidOut(board, 'DRAWN'));
}

async function pointHandAt(cell: IHexCoordinates): Promise<void> {
  ring.place(HAND);
  ring.aim(cell);
  await nextTick();
}

function withPortalOptions(options: BoardSnapshot['tokens'][number]['options']): void {
  const snapshot = world.snapshot!;
  const tokens = snapshot.tokens.map((token) =>
    token.kind === 'homeland-gate' ? { ...token, options } : token,
  );
  world.swapMap({ kind: 'updated', served: { ...snapshot, tokens } });
}

beforeEach(async () => {
  const pinia = createPinia();
  setActivePinia(pinia);
  seedFakeSession(HERO);
  const game = productionGame();
  layTokensOn('camping', game);
  layTokensOn('silesia', game);
  fakeStandAt('camping', BESIDE_PORTAL);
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
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe('REQ-GATE-016 ENTER shows only for the tool on the portal', () => {
  it('REQ-RETURN-024 requests expiry once at the deadline across board updates', async () => {
    vi.useFakeTimers();
    try {
      const expiry = { originId: 'play:t1', remainingMs: 300_000 };
      const update = () =>
        world.swapMap({
          kind: 'updated',
          served: { ...world.snapshot!, portalExpiry: { ...expiry } },
        });
      const refetch = vi.spyOn(world, 'refetchWorld').mockResolvedValue();
      update();
      await nextTick();
      await vi.advanceTimersByTimeAsync(150_000);
      update();
      await nextTick();
      await vi.advanceTimersByTimeAsync(149_999);
      expect(sentCommands.some(({ command }) => command.type === 'WORLD_EXPIRE_PORTAL')).toBe(
        false,
      );
      await vi.advanceTimersByTimeAsync(1);
      expect(
        sentCommands.filter(({ command }) => command.type === 'WORLD_EXPIRE_PORTAL'),
      ).toHaveLength(1);
      expect(refetch).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  it('REQ-RETURN-012 shows USE only at a server-approved cell under the scroll', async () => {
    const stack = mintItem(emptyInventoryState(HERO), 'hero-portal', 10);
    useHeroInventoryStore().items = [{ ...stack, slotKey: 'eq:weapon', isNew: false }];
    world.swapMap({
      kind: 'updated',
      served: {
        ...world.snapshot!,
        cellOptions: [FREE_CELL, { columnIndex: 6, rowIndex: 5 }].map((cell) => ({
          cell,
          toolId: stack.id,
          action: 'USE' as const,
        })),
      },
    });
    await nextTick();
    expect(enterButton()).toBeNull();
    ring.place(stack.id, FREE_CELL);
    await nextTick();
    expect(enterButton()?.dataset.action).toBe('USE');
    expect(enterButton()?.textContent?.trim()).toBe(i18n.global.t('tool.use'));
    const badge = enterButton()!;
    const tile = toolHex()!;
    expect(tile.contains(badge)).toBe(true);
    ring.aim({ columnIndex: 6, rowIndex: 5 });
    await nextTick();
    expect(toolHex()).toBe(tile);
    expect(enterButton()).toBe(badge);
    expect(tile.getAttribute('data-cell')).toBe('6:5');
    ring.aim(CAMP_PORTAL);
    await nextTick();
    expect(enterButton()).toBeNull();
  });

  it('REQ-RETURN-013 gives the hand only ENTER at the camp endpoint', async () => {
    const snapshot = world.snapshot!;
    const portal = snapshot.tokens.find((token) => token.kind === 'homeland-gate')!;
    const tokens = snapshot.tokens.map((token) =>
      token === portal
        ? {
            ...token,
            kind: 'hero-portal-endpoint',
          }
        : token,
    );
    world.swapMap({ kind: 'updated', served: { ...snapshot, tokens } });
    await pointHandAt(CAMP_PORTAL);
    expect(enterButton()?.dataset.action).toBe('ENTER');
    expect(host.querySelectorAll('.token-action button')).toHaveLength(1);
  });

  it('REQ-GATE-016 the hand on the portal shows ENTER with the existing label', async () => {
    await pointHandAt(CAMP_PORTAL);

    expect(enterButton()?.dataset.action).toBe('ENTER');
    expect(enterButton()?.textContent?.trim()).toBe(i18n.global.t('itemTooltip.capability.enter'));
  });

  it('REQ-GATE-016 ENTER takes the place of "-" and "-" comes back beside the portal', async () => {
    await pointHandAt(CAMP_PORTAL);
    const putBack = () => toolHex()!.querySelector('[data-testid="tool-hide-button"]');
    expect(putBack()).toBeNull();

    await pointHandAt(FREE_CELL);

    expect(putBack()).not.toBeNull();
  });

  it('REQ-GATE-016 no tool in the ring shows nothing', () => {
    expect(enterButton()).toBeNull();
  });

  it('REQ-GATE-016 ENTER goes away when the hand leaves the portal', async () => {
    await pointHandAt(CAMP_PORTAL);

    await pointHandAt(FREE_CELL);

    expect(toolHex()).not.toBeNull();
    expect(enterButton()).toBeNull();
  });

  it('REQ-GATE-016 options of another tool show nothing', async () => {
    withPortalOptions([{ toolId: `${HERO}:hand:shield`, action: EHexActionType.ENTER }]);

    await pointHandAt(CAMP_PORTAL);

    expect(toolHex()).not.toBeNull();
    expect(enterButton()).toBeNull();
  });
});

it('REQ-GATE-012 a portal without options draws nothing and shows no message', async () => {
  withPortalOptions([]);

  await pointHandAt(CAMP_PORTAL);

  expect(toolHex()).not.toBeNull();
  expect(enterButton()).toBeNull();
  expect(useBannerMessageStore().text).toBeNull();
});

it('REQ-GATE-017 two clicks send one command with the tool, the target and the action', async () => {
  const boardId = world.currentMapId;
  await pointHandAt(CAMP_PORTAL);
  const button = enterButton()!;

  button.click();
  button.click();
  await vi.waitFor(() => expect(world.currentLocationKey).toBe('silesia'));

  expect(sentCommands.map(({ command }) => command)).toEqual([
    {
      type: 'WORLD_INTERACT',
      payload: {
        heroId: HERO,
        expectedMapId: boardId,
        toolId: HAND,
        targetId: `${boardId}:7:4`,
        action: 'ENTER',
      },
    },
  ]);
});

it('REQ-GATE-022 the ring is closed before the renderer gets the new board', async () => {
  const ringAtNewBoard: unknown[] = [];
  await pointHandAt(CAMP_PORTAL);
  const stop = watch(
    () => renderer.snapshot.value?.boardId,
    () => ringAtNewBoard.push(ring.shown.value),
    { flush: 'sync' },
  );

  enterButton()!.click();
  await vi.waitFor(() => expect(world.currentLocationKey).toBe('silesia'));
  stop();

  expect(ringAtNewBoard).toEqual([null]);
});

it('REQ-GATE-018 a refusal shows the alert and keeps the hero, the board and the ring', async () => {
  await pointHandAt(CAMP_PORTAL);
  const before = world.snapshot;
  fakePlaceHero(FAR_FROM_PORTAL);

  enterButton()!.click();
  await vi.waitFor(() => expect(useBannerMessageStore().text).not.toBeNull());

  expect(useBannerMessageStore().text).toContain('NOT_ADJACENT');
  expect(world.snapshot).toBe(before);
  expect(ring.shown.value).toEqual({ toolId: HAND, cell: CAMP_PORTAL });
});

it('REQ-GATE-019 a crossing without a walk installs the new board and its route', async () => {
  await pointHandAt(CAMP_PORTAL);

  enterButton()!.click();
  await vi.waitFor(() => expect(routeToLocation).toHaveBeenCalledWith('silesia'));

  expect(world.snapshot?.locationKey).toBe('silesia');
  expect(world.heroCell).not.toBeNull();
  expect(useBannerMessageStore().text).toBeNull();
});

describe('REQ-CAVE-005 the closed dungeon has its own message', () => {
  const ENTRANCE = { columnIndex: 10, rowIndex: 3 };
  const BESIDE_ENTRANCE = { columnIndex: 9, rowIndex: 3 };

  const startLocale = i18n.global.locale.value;

  afterEach(() => {
    i18n.global.locale.value = startLocale;
  });

  it.each([
    { locale: 'uk', text: 'Підземелля поки що закрите' },
    { locale: 'en', text: 'The dungeon is closed for now' },
  ] as const)('REQ-CAVE-005 ENTER shows "$text" and keeps the ring open', async (row) => {
    i18n.global.locale.value = row.locale;
    fakeStandAt('silesia', BESIDE_ENTRANCE);
    world.goToLocation('silesia');
    await nextTick();
    await pointHandAt(ENTRANCE);
    const before = world.snapshot;
    vi.mocked(interaction.interact).mockReturnValueOnce(refuse('DUNGEON_CLOSED'));

    enterButton()!.click();
    await vi.waitFor(() => expect(useBannerMessageStore().text).not.toBeNull());

    expect(useBannerMessageStore().text).toBe(row.text);
    expect(world.snapshot).toBe(before);
    expect(world.heroCell).toEqual(BESIDE_ENTRANCE);
    expect(ring.shown.value).toEqual({ toolId: HAND, cell: ENTRANCE });
  });
});
