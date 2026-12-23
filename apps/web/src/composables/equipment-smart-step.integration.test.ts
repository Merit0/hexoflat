import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { isEnterableTile } from '@hexoflat/engine/hero-movement/move-planner';
import { testItemToken } from '@hexoflat/engine/tokens/item-token-test-setup';
import { EHexobjectGroup } from '@hexoflat/engine/abstraction/hexobject-abstraction';
import type { InventoryStateItem } from '@hexoflat/engine/inventory/inventory-state';
import { getHexNeighbors } from '@hexoflat/engine/utils/hex-utils';
import { useHeroStore } from '@/stores/hero-store';
import { useWorldMapStore } from '@/stores/world-map-store';
import { inventorySession } from '@/services/inventory/inventory-session';
import { fakeStandIn, seedFakeSession } from '@/test-support/fake-session';
import {
  fakeInventoryRow,
  fakeProgressRow,
  fakeStoredWorldOf,
  sentCommands,
} from '@/test-support/fake-player-server';
import { heroCellOf } from '@hexoflat/engine/world/hero-presence';

vi.mock('@/services/player/player-socket', async () =>
  (await import('@/test-support/fake-player-server')).fakePlayerSocketModule(),
);

function setup() {
  const hero = useHeroStore();
  hero.hero.id = 'hero-1';
  seedFakeSession(hero.hero.id, { will: 0 });
  fakeProgressRow().state.paidSteps = 4;
  fakeStandIn('silesia');
  hero.loadKnowledge();
  useWorldMapStore().loadLocationMap('silesia');
  const held = fakeStoredWorldOf('silesia')!;
  const at = heroCellOf(held)!;
  const target = getHexNeighbors(at).find((hex) => isEnterableTile(held.map, hex))!;
  const shield: InventoryStateItem = {
    id: 'hero-1:smart-step',
    key: 'shield',
    type: EHexobjectGroup.EQUIPMENT,
    amount: 1,
    token: {
      ...testItemToken(hero.hero.id, 'smart-step', 'shield')!,
      attributes: [{ key: 'smart-step', value: 5 }],
    },
  };
  return { hero, at, target, shield };
}

describe('A04 Smart Step server projection', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    localStorage.clear();
  });

  it('REQ-WB-1e accepts the fifth step at zero Will with Smart Step equipped', async () => {
    const { hero, target, shield } = setup();
    fakeInventoryRow().state.equip.shield = shield;

    expect(await hero.moveHeroTo(target)).toBe(true);

    expect(useWorldMapStore().heroCell).toEqual(target);
    expect(hero.knowledge?.current).toBe(0);
    expect(hero.paidSteps).toBe(5);
    expect(sentCommands.map(({ command }) => command.type)).toEqual(['WORLD_MOVE_TO']);
  });

  it('REQ-WB-1e leaves the step counter and position unchanged with Smart Step in the bag', async () => {
    const { hero, at, target, shield } = setup();
    fakeInventoryRow().state.bag[0] = shield;

    expect(await hero.moveHeroTo(target)).toBe(false);

    expect(useWorldMapStore().heroCell).toEqual(at);
    expect(hero.paidSteps).toBe(4);
    expect(inventorySession.paidSteps).toBe(4);
    expect(sentCommands.map(({ command }) => command.type)).toEqual(['WORLD_MOVE_TO']);
  });
});
