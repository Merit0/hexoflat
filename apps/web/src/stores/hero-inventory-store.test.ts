import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { createApp, nextTick, type App, type ComponentInternalInstance } from 'vue';
import { getPrototype } from '@hexoflat/engine';
import { EHexobjectGroup } from '@hexoflat/engine/abstraction/hexobject-abstraction';
import { HEXOBJECT_KEYS } from '@hexoflat/engine/registry/hexobjects-registry';
import HeroEquipBoard from '@/a-game-scenes/inventory-scene/components/hero-equip-board.vue';
import { inventoryDragState } from '@/composables/use-inventory-drag';
import { useItemTooltip } from '@/composables/use-item-tooltip';
import { i18n } from '@/i18n';
import { itemLook } from '@/render/token-look';
import { readInventoryState } from '@/services/inventory/inventory-store-io';
import { fakeBoardSnapshot, seedFakeSession } from '@/test-support/fake-session';
import { useHeroInventoryStore } from './hero-inventory-store';
import { useHeroStashStore } from './hero-stash-store';
import { useWorldMapStore } from './world-map-store';

vi.mock('@/services/player/player-socket', async () =>
  (await import('@/test-support/fake-player-server')).fakePlayerSocketModule(),
);

const SCROLL = HEXOBJECT_KEYS.RETURN_SCROLL;
const POTION = HEXOBJECT_KEYS.HEALTH_BOTTLE;

describe('useHeroInventoryStore: countItem / takeFromInventory', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    localStorage.clear();
  });

  it('counts a stack and takes from it one at a time', () => {
    const inventory = useHeroInventoryStore();
    inventory.hydrate();
    inventory.putToInventory(POTION, 3);

    expect(inventory.countItem(POTION)).toBe(3);
    expect(inventory.takeFromInventory(POTION, 1)).toEqual({ ok: true });
    expect(inventory.countItem(POTION)).toBe(2);
  });

  it('removes the stack when the last item is taken and refuses to overdraw', () => {
    const inventory = useHeroInventoryStore();
    inventory.hydrate();
    inventory.putToInventory(POTION, 1);

    expect(inventory.takeFromInventory(POTION, 2)).toEqual({ ok: false });
    expect(inventory.countItem(POTION)).toBe(1);
    expect(inventory.takeFromInventory(POTION, 1)).toEqual({ ok: true });
    expect(inventory.items.some((item) => item.key === POTION)).toBe(false);
  });

  it('takes a potion that sits in a hand slot and leaves the slot empty', () => {
    const inventory = useHeroInventoryStore();
    inventory.hydrate();
    inventory.putToInventory(POTION, 1);
    const potion = inventory.items.find((item) => item.key === POTION)!;
    inventory.moveItemToSlot(potion.id, 'eq:weapon');

    inventory.takeFromInventory(POTION, 1);

    expect(inventory.equippedItems.weapon).toBeNull();
  });
});

describe('useHeroInventoryStore: a fresh hero', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    localStorage.clear();
  });

  it('starts with no items at all', () => {
    const inventory = useHeroInventoryStore();
    inventory.hydrate();

    expect(inventory.items).toEqual([]);
    expect(inventory.countItem(SCROLL)).toBe(0);
    expect(inventory.countItem(HEXOBJECT_KEYS.COINS)).toBe(0);
  });

  it('keeps nothing in localStorage: a new store starts empty again', () => {
    const first = useHeroInventoryStore();
    first.hydrate();
    first.putToInventory(SCROLL, 5);

    setActivePinia(createPinia());
    const second = useHeroInventoryStore();
    second.hydrate();

    expect(second.countItem(SCROLL)).toBe(0);
  });

  it('uses granted scrolls one by one', () => {
    const inventory = useHeroInventoryStore();
    inventory.hydrate();
    inventory.putToInventory(SCROLL, 5);

    expect(inventory.takeFromInventory(SCROLL, 1)).toEqual({ ok: true });
    expect(inventory.takeFromInventory(SCROLL, 1)).toEqual({ ok: true });

    expect(inventory.countItem(SCROLL)).toBe(3);
  });
});

describe('useHeroInventoryStore: unequipHand', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    localStorage.clear();
  });

  it('moves the held item into the bag and leaves the slot empty', () => {
    const inventory = useHeroInventoryStore();
    inventory.hydrate();
    inventory.putToInventory(SCROLL, 5);
    const scroll = inventory.items.find((item) => item.key === SCROLL)!;
    inventory.moveItemToSlot(scroll.id, 'eq:weapon');
    expect(inventory.equippedItems.weapon?.key).toBe(SCROLL);

    expect(inventory.unequipHand('weapon')).toBe(true);
    expect(inventory.equippedItems.weapon).toBeNull();
    expect(inventory.items.find((item) => item.id === scroll.id)?.slotKey).not.toBe('eq:weapon');
    expect(inventory.countItem(SCROLL)).toBeGreaterThan(0);
  });

  it('does nothing for an empty hand', () => {
    const inventory = useHeroInventoryStore();
    inventory.hydrate();
    expect(inventory.unequipHand('shield')).toBe(false);
  });

  it('keeps the item in the hand when the bag is full', () => {
    const inventory = useHeroInventoryStore();
    inventory.hydrate();
    inventory.putToInventory(SCROLL, 5);
    const scroll = inventory.items.find((item) => item.key === SCROLL)!;
    inventory.moveItemToSlot(scroll.id, 'eq:weapon');
    for (const slotKey of [...inventory.freeSlotKeys]) {
      const id = crypto.randomUUID();
      inventory.items.push({
        id,
        key: POTION,
        type: EHexobjectGroup.LOOT,
        stackKey: id,
        amount: 1,
        slotKey,
        isNew: false,
      });
    }
    expect(inventory.freeSlotKeys).toHaveLength(0);

    expect(inventory.unequipHand('weapon')).toBe(false);
    expect(inventory.equippedItems.weapon?.key).toBe(SCROLL);
  });
});

describe('the hand slots of Inventory', () => {
  const HAND = HEXOBJECT_KEYS.HAND;
  let app: App;
  let host: HTMLElement;

  beforeEach(async () => {
    const pinia = createPinia();
    setActivePinia(pinia);
    localStorage.clear();
    seedFakeSession('hero-1');
    useHeroInventoryStore().hydrate();
    const served = fakeBoardSnapshot('camping');
    useWorldMapStore().$patch((state) => {
      (state as { snapshot: unknown }).snapshot = served;
    });
    host = document.createElement('div');
    document.body.appendChild(host);
    app = createApp(HeroEquipBoard).use(pinia).use(i18n);
    app.mount(host);
    await nextTick();
  });

  afterEach(() => {
    app.unmount();
    host.remove();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const slotHex = (slot: string) =>
    host.querySelector<HTMLElement>(`[data-testid="equip-slot-${slot}"]`)!;
  const tokenIn = (slot: string) =>
    slotHex(slot).querySelector<HTMLElement>('[data-testid^="equip-token-"]');
  const shownIn = (slot: string) => tokenIn(slot)?.dataset.testid ?? null;
  const handIn = (slot: string) =>
    useWorldMapStore().snapshot!.tools.find((tool) => tool.slot === slot)!;

  it('REQ-TOOL-29 an empty slot shows its own hand from the snapshot, with its picture and light', () => {
    const { sprite, light } = itemLook({ key: HAND });
    for (const slot of ['weapon', 'shield']) {
      expect(shownIn(slot)).toBe(`equip-token-${handIn(slot).id}`);
      expect(tokenIn(slot)!.querySelector<HTMLElement>('.icon')!.style.backgroundImage).toContain(
        sprite!,
      );
      expect(slotHex(slot).style.backgroundImage).toContain(light!);
    }
    expect(shownIn('weapon')).not.toBe(shownIn('shield'));
    expect(shownIn('armor')).toBeNull();
  });

  it('REQ-TOOL-29 an equipped item takes the place of the hand of its slot only', async () => {
    const inventory = useHeroInventoryStore();
    inventory.putToInventory(SCROLL, 1);
    const scroll = inventory.items.find((item) => item.key === SCROLL)!;
    inventory.moveItemToSlot(scroll.id, 'eq:weapon');
    await nextTick();

    expect(shownIn('weapon')).toBe(`equip-token-${scroll.id}`);
    expect(shownIn('shield')).toBe(`equip-token-${handIn('shield').id}`);
  });

  it('REQ-TOOL-29 a slot without an item and without a hand in the snapshot is an empty hex', async () => {
    useWorldMapStore().$patch((state) => {
      const { snapshot } = state;
      (state as { snapshot: unknown }).snapshot = {
        ...snapshot!,
        tools: snapshot!.tools.filter(({ slot }) => slot === 'shield'),
      };
    });
    await nextTick();

    expect(shownIn('weapon')).toBeNull();
    expect(slotHex('weapon').style.backgroundImage).toBe('');
    expect(shownIn('shield')).toBe(`equip-token-${handIn('shield').id}`);
  });

  it('REQ-TOOL-29 the saved inventory holds no hand', () => {
    const inventory = useHeroInventoryStore();
    const saved = readInventoryState({ inventory, stash: useHeroStashStore() });
    expect(JSON.stringify(saved)).not.toContain(`"${HAND}"`);
    expect(inventory.items.some((item) => item.key === HAND)).toBe(false);
  });

  it('REQ-TOOL-29 the tooltip of a hand names it and marks it equipped', () => {
    vi.useFakeTimers();
    tokenIn('shield')!.dispatchEvent(new MouseEvent('mouseenter'));
    vi.runAllTimers();
    expect(useItemTooltip().view.value).toMatchObject({ equipped: true });
  });

  it('REQ-TOOL-45 a slot token of another group keeps its own group', async () => {
    const groupIn = (slot: string) => {
      const element = tokenIn(slot) as unknown as {
        __vueParentComponent: ComponentInternalInstance;
      };
      return (element.__vueParentComponent.props.item as { type: EHexobjectGroup }).type;
    };
    const { groupType } = getPrototype(POTION);
    expect(groupType).not.toBe(EHexobjectGroup.TOOL);
    useWorldMapStore().$patch((state) => {
      const { snapshot } = state;
      (state as { snapshot: unknown }).snapshot = {
        ...snapshot!,
        tools: snapshot!.tools.map((tool) =>
          tool.slot === 'weapon' ? { ...tool, kind: POTION } : tool,
        ),
      };
    });
    await nextTick();

    expect([groupIn('weapon'), groupIn('shield')]).toEqual([groupType, EHexobjectGroup.TOOL]);
  });

  const pull = (slot: string) => {
    Object.assign(document, { elementsFromPoint: () => [] });
    const at = { button: 0, clientX: 0, clientY: 0 };
    tokenIn(slot)!.dispatchEvent(new MouseEvent('pointerdown', at));
    window.dispatchEvent(new MouseEvent('pointermove', { clientX: 60, clientY: 60 }));
    const { isDragging } = inventoryDragState;
    window.dispatchEvent(new MouseEvent('pointerup', { clientX: 60, clientY: 60 }));
    return isDragging;
  };

  it('REQ-TOOL-30 a hand starts no drag, while an item in the same slot does', async () => {
    expect([pull('weapon'), pull('shield')]).toEqual([false, false]);

    const inventory = useHeroInventoryStore();
    inventory.putToInventory(SCROLL, 1);
    const scroll = inventory.items.find((item) => item.key === SCROLL)!;
    inventory.moveItemToSlot(scroll.id, 'eq:weapon');
    await nextTick();
    expect([pull('weapon'), pull('shield')]).toEqual([true, false]);
  });

  it('REQ-TOOL-30 nothing offers to move or remove a hand, and it adds no weight', () => {
    const inventory = useHeroInventoryStore();
    for (const slot of ['weapon', 'shield'] as const) {
      expect(tokenIn(slot)!.classList).not.toContain('cursor-grab');
      expect(slotHex(slot).querySelector('button')).toBeNull();
      expect(inventory.unequipHand(slot)).toBe(false);
      inventory.moveItemToSlot(handIn(slot).id, 'r0c1');
      expect(shownIn(slot)).toBe(`equip-token-${handIn(slot).id}`);
    }
    expect(inventory.items).toEqual([]);
    expect(inventory.carriedWeightKg).toBe(0);
  });
});
