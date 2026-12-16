import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { effectScope, nextTick } from 'vue';
import type { IHeroToolPort } from '@hexoflat/engine/abstraction/abstract-action';
import { HEXOBJECT_KEYS } from '@hexoflat/engine/registry/hexobjects-registry';
import { useHeroInventoryStore, type InventoryItem } from '@/stores/hero-inventory-store';
import { useHeroToolStore } from '@/stores/hero-tool-store';
import { buildClientHint } from '@/services/world/served-world';
import { useStopToolWhenUnequipped } from './use-stop-tool-when-unequipped';

const COORDS = { columnIndex: 3, rowIndex: 3 };

function shieldItem(): InventoryItem {
  return {
    id: 'shield-1',
    key: HEXOBJECT_KEYS.SHIELD,
    slotKey: 'eq:shield',
    amount: 1,
  } as InventoryItem;
}

describe('useStopToolWhenUnequipped', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  it('REQ-TOOL-WEAR-13: predicts repeated tool use without storing wear', () => {
    const heroTool = useHeroToolStore();
    const port: Pick<IHeroToolPort, 'consumeDurability'> = heroTool;
    heroTool.useTool(HEXOBJECT_KEYS.AXE, COORDS);
    const before = { ...heroTool.$state };

    for (let attempt = 0; attempt < 11; attempt += 1) {
      expect(port.consumeDurability(0.1)).toBe(true);
    }

    expect(heroTool.$state).toEqual(before);
    expect(heroTool.$state).not.toHaveProperty('durability');
    expect(heroTool.$state).not.toHaveProperty('durabilityMax');
  });

  it('stops the active tool once its item leaves the equipment slots', async () => {
    const inventory = useHeroInventoryStore();
    const heroTool = useHeroToolStore();
    inventory.items.push(shieldItem());
    heroTool.useTool(HEXOBJECT_KEYS.SHIELD, COORDS);

    const onStop = vi.fn();
    effectScope().run(() => useStopToolWhenUnequipped(onStop));

    inventory.items[0].slotKey = 'bag:0';
    await nextTick();

    expect(onStop).toHaveBeenCalledTimes(1);
  });

  it('keeps the tool while its item stays equipped', async () => {
    const inventory = useHeroInventoryStore();
    const heroTool = useHeroToolStore();
    inventory.items.push(shieldItem());
    heroTool.useTool(HEXOBJECT_KEYS.SHIELD, COORDS);

    const onStop = vi.fn();
    effectScope().run(() => useStopToolWhenUnequipped(onStop));

    inventory.items.push({
      ...shieldItem(),
      id: 'other',
      key: HEXOBJECT_KEYS.COINS,
      slotKey: 'bag:1',
    });
    await nextTick();

    expect(onStop).not.toHaveBeenCalled();
  });

  it('does nothing when no tool is active', async () => {
    const inventory = useHeroInventoryStore();
    inventory.items.push(shieldItem());

    const onStop = vi.fn();
    effectScope().run(() => useStopToolWhenUnequipped(onStop));

    inventory.items[0].slotKey = 'bag:0';
    await nextTick();

    expect(onStop).not.toHaveBeenCalled();
  });

  it.each(['remove', 'move to bag'])(
    'REQ-TOOL-WEAR-09: switches to HAND on %s even with another axe in hand',
    async (operation) => {
      const inventory = useHeroInventoryStore();
      const heroTool = useHeroToolStore();
      const axe = { ...shieldItem(), id: 'axe-1', key: HEXOBJECT_KEYS.AXE, slotKey: 'eq:weapon' };
      inventory.items.push(axe, { ...axe, id: 'axe-2', slotKey: 'eq:shield' });
      heroTool.useTool(HEXOBJECT_KEYS.AXE, COORDS, null, axe.id);
      const scope = effectScope();
      scope.run(() => useStopToolWhenUnequipped(() => heroTool.stopTool()));

      try {
        expect(buildClientHint(heroTool).tool).toMatchObject({
          active: HEXOBJECT_KEYS.AXE,
          itemId: axe.id,
        });
        if (operation === 'remove') inventory.items.splice(0, 1);
        else inventory.items[0].slotKey = 'r0c1';

        expect(buildClientHint(heroTool).tool.active).toBe(HEXOBJECT_KEYS.HAND);
        await nextTick();

        expect(heroTool.activeTool).toBe(HEXOBJECT_KEYS.HAND);
        expect(heroTool.activeItemId).toBeNull();
        expect(buildClientHint(heroTool)).toEqual({
          tool: { active: HEXOBJECT_KEYS.HAND, dragging: false, hover: null },
        });
      } finally {
        scope.stop();
      }
    },
  );
});
