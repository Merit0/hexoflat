import { showFakeHeroAt } from '@/test-support/fake-session';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp, nextTick, type App } from 'vue';
import type { InventoryItem } from '@/stores/hero-inventory-store';
import { createPinia, setActivePinia, type Pinia } from 'pinia';
import { i18n } from '@/i18n';
import { useHeroToolStore } from '@/stores/hero-tool-store';
import { questRun } from '@/services/quests/quest-run-projection';
import type { QuestProjection } from '@hexoflat/engine/quests/projection';
import { EHexobjectGroup } from '@hexoflat/engine/abstraction/hexobject-abstraction';
import { getHexNeighbors, hexDistance } from '@hexoflat/engine/utils/hex-utils';
import EquipToken from './equip-token.vue';

const worldPosition = { columnIndex: 2, rowIndex: 3 };
const questPosition = { columnIndex: 18, rowIndex: 16 };
let app: App;
let pinia: Pinia;
let host: HTMLDivElement;

function mountToken(item: InventoryItem) {
  app = createApp(EquipToken, { item }).use(pinia).use(i18n);
  app.mount(host);
}

beforeEach(() => {
  localStorage.clear();
  pinia = createPinia();
  setActivePinia(pinia);
  questRun.value = null;
  showFakeHeroAt(worldPosition);
  host = document.createElement('div');
  document.body.append(host);
});

afterEach(() => {
  app.unmount();
  host.remove();
  questRun.value = null;
});

function mountHand() {
  mountToken({
    id: 'hand-token',
    key: 'hand',
    type: EHexobjectGroup.TOOL,
    amount: 1,
    slotKey: 'eq:weapon',
    isNew: false,
  });
}

describe('Inventory hand position on the active map', () => {
  beforeEach(mountHand);

  it.each(['[data-testid="equip-token-hand-token"]', 'button'])(
    'anchors %s beside the quest hero and allows orbit',
    async (selector) => {
      questRun.value = { position: questPosition } as QuestProjection;
      await nextTick();
      host.querySelector<HTMLElement>(selector)!.click();
      const tool = useHeroToolStore();
      expect(tool.heroHex).toEqual(questPosition);
      expect(hexDistance(tool.hover!, questPosition)).toBe(1);
      const next = getHexNeighbors(questPosition)[1];
      tool.updateHover(next);
      expect(tool.hover).toEqual(next);
      expect(tool.isDragging).toBe(true);
    },
  );
});
