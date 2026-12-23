import { showFakeHeroAt } from '@/test-support/fake-session';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp, defineComponent, nextTick, type App } from 'vue';
import { createPinia, setActivePinia } from 'pinia';
import { knowledgePanelMode, openKnowledgePanel } from '@/composables/use-knowledge-panel';
import { useHeroStashStore } from '@/stores/hero-stash-store';
import { useTraderStore } from '@/stores/trader-store';
import { useWorldMapStore } from '@/stores/world-map-store';
import type { ClientEngagement } from '@hexoflat/engine/squads/engagement';
import { inventorySession } from '@/services/inventory/inventory-session';
import { closeShopBoard } from './use-shop-board';
import { useShopSession } from './use-shop-session';
import { shopDrag } from './shop-drag-state';

let app: App;

function mountSession() {
  const pinia = createPinia();
  setActivePinia(pinia);
  const Probe = defineComponent({
    setup() {
      useShopSession();
      return () => null;
    },
  });
  app = createApp(Probe).use(pinia);
  app.mount(document.createElement('div'));
}

const shopOpen = () => useTraderStore().isOpen;

describe('useShopSession', () => {
  beforeEach(async () => {
    knowledgePanelMode.value = null;
    mountSession();
    showFakeHeroAt({ columnIndex: 9, rowIndex: 8 });
    await nextTick();
    useTraderStore().open('ilva');
    await nextTick();
  });
  afterEach(() => app.unmount());

  it('closes with the close action', () => {
    closeShopBoard();
    expect(shopOpen()).toBe(false);
  });

  it('closes when the hero walks to another hex', async () => {
    showFakeHeroAt({ columnIndex: 9, rowIndex: 9 });
    await nextTick();
    expect(shopOpen()).toBe(false);
  });

  it('does not close for a new coordinates object on the same hex', async () => {
    showFakeHeroAt({ columnIndex: 9, rowIndex: 8 });
    await nextTick();
    expect(shopOpen()).toBe(true);
  });

  it('closes when the hero changes location', async () => {
    useWorldMapStore().currentLocationKey = 'cave';
    await nextTick();
    expect(shopOpen()).toBe(false);
  });

  it('closes when the hero is engaged', async () => {
    useWorldMapStore().snapshot = {
      ...useWorldMapStore().snapshot!,
      engagement: { heroIds: [inventorySession.heroId] } as ClientEngagement,
    };
    await nextTick();
    expect(shopOpen()).toBe(false);
  });

  it('closes when the Book of Will opens', async () => {
    openKnowledgePanel('hall');
    await nextTick();
    expect(shopOpen()).toBe(false);
  });

  it('closes when the stash opens', async () => {
    useHeroStashStore().open();
    await nextTick();
    expect(shopOpen()).toBe(false);
    expect(useHeroStashStore().isOpen).toBe(true);
  });

  it('closes on Escape and ignores other keys', () => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(shopOpen()).toBe(true);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(shopOpen()).toBe(false);
  });

  it('Escape during a drag leaves the shop open', () => {
    shopDrag.active = true;
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(shopOpen()).toBe(true);
    shopDrag.active = false;
  });

  it('closing the board drops a drag', () => {
    shopDrag.active = true;
    closeShopBoard();
    expect(shopDrag.active).toBe(false);
  });
});
