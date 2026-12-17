import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { HexMapBuilder } from '@hexoflat/engine/map/builders/hex-map-builder';
import { HEXOBJECT_KEYS as K } from '@hexoflat/engine/registry/hexobjects-registry';
import { knowledgePanelMode } from '@/composables/use-knowledge-panel';
import { openShopBoard } from '@/composables/use-shop-board';
import { useWorldCellClick } from '@/composables/use-board-crossing';
import { askEffortStep } from '@/composables/use-effort-step';
import { useHeroStore } from '@/stores/hero-store';
import { useHeroToolStore } from '@/stores/hero-tool-store';
import { useTraderStore } from '@/stores/trader-store';
import { useWorldMapStore } from '@/stores/world-map-store';
import { fakeStandAt, holdLocalWorld, seedFakeSession } from '@/test-support/fake-session';
import { testGame } from '@hexoflat/engine/world/game-boards-test-setup';

vi.mock('@/services/player/player-socket', async () =>
  (await import('@/test-support/fake-player-server')).fakePlayerSocketModule(),
);

const START = { columnIndex: 0, rowIndex: 0 };
const TARGET = { columnIndex: 1, rowIndex: 0 };

function setup() {
  setActivePinia(createPinia());
  localStorage.clear();
  knowledgePanelMode.value = null;
  const world = useWorldMapStore();
  const hero = useHeroStore();
  hero.hero.id = 'hero-1';
  seedFakeSession('hero-1');
  hero.loadKnowledge();
  const map = new HexMapBuilder(testGame()).name('walk-test').width(3).height(3).build();
  for (const tile of map.tiles) {
    tile.hexBackgroundImagePath = '/hex-assets/placement-hex.png';
    tile.isRevealed = true;
  }
  holdLocalWorld({
    locationKey: 'camping',
    mapId: 'walk-test-map',
    map,
    heroCoordinates: START,
  });
  fakeStandAt('camping', START);
  world.goToLocation('camping');
  return {
    hero,
    tool: useHeroToolStore(),
    trader: useTraderStore(),
    click: useWorldCellClick(askEffortStep),
  };
}

describe('walking with the hand tool working on the trader stall (no mocks)', () => {
  let ctx: ReturnType<typeof setup>;
  beforeEach(() => {
    ctx = setup();
    ctx.tool.useTool(K.HAND, START);
  });

  it('walks to the clicked hex while the shop is open', async () => {
    openShopBoard('ilva');
    expect(ctx.trader.isOpen).toBe(true);

    await ctx.click(TARGET);

    expect(ctx.hero.heroCoordinates).toEqual(TARGET);
  });

  it('closes the shop and stops the tool when the hero walks away', async () => {
    openShopBoard('ilva');

    await ctx.click(TARGET);

    expect(ctx.trader.isOpen).toBe(false);
    expect(ctx.tool.isDragging).toBe(false);
    expect(ctx.tool.activeTool).toBeNull();
  });
});
