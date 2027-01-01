import { afterEach, beforeEach } from 'vitest';
import { createApp, h, nextTick, type App } from 'vue';
import { createPinia, setActivePinia } from 'pinia';
import { HexObjectFactory } from '@hexoflat/engine/factory/hex-object-factory';
import type { THexobjectKey } from '@hexoflat/engine/registry/hexobjects-registry';
import { holdTool } from '@hexoflat/engine/token-interaction/harvest-test-setup';
import { coordinateKey, parseCoordinateKey } from '@hexoflat/engine/utils/hex-utils';
import { exploreCells } from '@hexoflat/engine/world/exploration-test-setup';
import { croupierOf } from '@hexoflat/engine/world/game-boards';
import { productionGame } from '@hexoflat/engine/world/game-boards-test-setup';
import { createServerWorldWithoutHero } from '@hexoflat/engine/world/hero-presence-test-setup';
import { NO_GEAR } from '@hexoflat/engine/world/hero-sight-test-setup';
import type { ServerWorld } from '@hexoflat/engine/world/server-world';
import { withTokensLaidOut } from '@hexoflat/engine/world/token-layout';
import WorldMapBoard from '@/a-game-scenes/map-scene/components/world-map-board.vue';
import { useMapToolRing } from '@/composables/use-map-tool-ring';
import { i18n } from '@/i18n';
import { useHeroInventoryStore } from '@/stores/hero-inventory-store';
import { useWorldMapStore } from '@/stores/world-map-store';
import { fakeInventoryRow, fakeStoreWorld } from '@/test-support/fake-player-server';
import { fakeStandAt, seedFakeSession } from '@/test-support/fake-session';
import type { ToolRing } from '@/tool-ring/tool-ring';

const HERO = 'hero-1';
const SPOTS = {
  silesia: { cell: '4:4', beside: '3:4' },
  camping: { cell: '7:6', beside: '7:5' },
};

interface Pile {
  readonly kind: THexobjectKey;
  readonly tool: 'axe' | 'pickaxe' | 'hand';
  readonly count: number;
  readonly prepare?: (board: ServerWorld) => void;
}

function heldTool(tool: Pile['tool']) {
  if (tool === 'hand') return { toolId: `${HERO}:hand:weapon`, items: [] };
  const { state } = fakeInventoryRow();
  const toolId = holdTool(state, tool, 'weapon');
  const held = { ...state.equip.weapon!, slotKey: 'eq:weapon' as const, isNew: false };
  return { toolId, items: [held] };
}

export function toolRingOverPile() {
  let app: App;

  beforeEach(() => {
    setActivePinia(createPinia());
    seedFakeSession(HERO);
  });
  afterEach(() => {
    app.unmount();
    localStorage.clear();
  });

  async function toolOver({ kind, tool, count, prepare }: Pile, location: keyof typeof SPOTS) {
    const cell = parseCoordinateKey(SPOTS[location].cell);
    const beside = parseCoordinateKey(SPOTS[location].beside);
    const game = productionGame();
    const bare = createServerWorldWithoutHero(location, 'board', 'seed', HERO, NO_GEAR, game);
    const board = withTokensLaidOut(bare, 'DRAWN');
    exploreCells(board.map, cell, beside);
    for (let laid = 0; laid < count; laid += 1)
      croupierOf(board.map).placeNewToken(board.map, cell, (id) =>
        HexObjectFactory.create(id, kind),
      );
    prepare?.(board);
    const { toolId, items } = heldTool(tool);
    fakeStoreWorld(board);
    fakeStandAt(location, beside);
    const world = useWorldMapStore();
    world.goToLocation(location);
    useHeroInventoryStore().items = items;
    let ring: ToolRing | undefined;
    const host = document.createElement('div');
    app = createApp({
      setup() {
        ring = useMapToolRing();
        return () =>
          h(WorldMapBoard, { stageElement: null, snapshot: world.snapshot, referenceFrame: null });
      },
    });
    app.use(i18n).mount(host);
    await nextTick();
    ring!.place(toolId, cell);
    await nextTick();
    return {
      toolId,
      laid: () =>
        world.snapshot!.tokens.filter(
          ({ kind: laidKind, coordinates }) =>
            laidKind === kind && coordinateKey(coordinates) === SPOTS[location].cell,
        ),
      button: host.querySelector<HTMLElement>('[data-testid="tool-action-button"]'),
    };
  }

  return { toolOver };
}
