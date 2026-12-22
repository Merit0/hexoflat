import * as servedWorld from '@/services/world/served-world';
import { refusedWorldCommand } from '@/services/inventory/world-command-result';
import { useWorldMapStore } from '@/stores/world-map-store';
import { showFakeHeroAt } from '@/test-support/fake-session';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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

describe('Inventory USE on the Return Scroll', () => {
  let mapId: string;

  beforeEach(() => {
    const world = useWorldMapStore();
    const served = world.snapshot!;
    world.swapMap({ kind: 'served', served });
    mapId = served.boardId;
    mountToken({
      id: 'return-scroll',
      key: 'return-scroll',
      type: EHexobjectGroup.EQUIPMENT,
      amount: 1,
      slotKey: 'eq:weapon',
      isNew: false,
    });
  });

  afterEach(() => vi.restoreAllMocks());

  it('REQ-PORTAL-01 sends Return Scroll use to the server and shows TOKEN_REFUSED', async () => {
    const send = vi
      .spyOn(servedWorld, 'portalCommandOnServer')
      .mockResolvedValue(refusedWorldCommand('TOKEN_REFUSED', mapId));

    host.querySelector<HTMLButtonElement>('button')!.click();

    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({ mapId, from: worldPosition }),
      'WORLD_PORTAL_OPEN',
      { target: getHexNeighbors(worldPosition)[0] },
    );
    await vi.waitFor(() =>
      expect(useHeroToolStore().actionMessage).toBe(i18n.global.t('portal.refusal.TOKEN_REFUSED')),
    );
  });

  it('REQ-PORTAL-01 leaves the revision conflict banner to inventory synchronization', async () => {
    const tool = useHeroToolStore();
    const banner = vi.spyOn(tool, 'setActionMessage');
    vi.spyOn(servedWorld, 'portalCommandOnServer').mockImplementation(() => {
      tool.setActionMessage(i18n.global.t('player.sync.restored'));
      return Promise.resolve(refusedWorldCommand('REVISION_CONFLICT', mapId));
    });

    host.querySelector<HTMLButtonElement>('button')!.click();
    await new Promise<void>((resolve) => setTimeout(resolve, 0));

    expect(banner).toHaveBeenCalledTimes(1);
  });

  it('REQ-PORTAL-02 ignores a second USE while the first portal command is pending', async () => {
    const pending = Promise.withResolvers<ReturnType<typeof refusedWorldCommand>>();
    const send = vi.spyOn(servedWorld, 'portalCommandOnServer').mockReturnValue(pending.promise);
    const button = host.querySelector<HTMLButtonElement>('button')!;

    button.click();
    button.click();
    pending.resolve(refusedWorldCommand('TOKEN_REFUSED', mapId));
    await nextTick();

    expect(send).toHaveBeenCalledTimes(1);
  });

  it('REQ-PORTAL-03 shows an unrecognized refusal code in the banner', async () => {
    const code = 'UNRECOGNIZED_PORTAL_REFUSAL';
    vi.spyOn(servedWorld, 'portalCommandOnServer').mockResolvedValue(
      refusedWorldCommand(code, mapId),
    );

    host.querySelector<HTMLButtonElement>('button')!.click();

    await vi.waitFor(() => {
      expect(useHeroToolStore().actionMessage).toContain(code);
    });
  });
});
