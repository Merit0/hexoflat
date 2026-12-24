import { EQUIP_SLOTS, type TEquipSlot } from '@hexoflat/engine/abstraction/hexobject-abstraction';
import type { InventoryItem } from '@hexoflat/engine/abstraction/inventory-abstraction';
import type {
  IInventoryAggregate,
  TEquipment,
  TItemCells,
} from '@hexoflat/engine/inventory/item-transfer';

const EQUIP_PREFIX = 'eq:';

export function equipSlotKeyOf(slot: TEquipSlot): string {
  return `${EQUIP_PREFIX}${slot}`;
}

export function toAggregate(
  items: InventoryItem[],
  stash: TItemCells,
  slotKeys: string[],
): IInventoryAggregate {
  const bySlot = new Map(items.map((item) => [item.slotKey, item]));
  const equip = {} as TEquipment;
  for (const slot of EQUIP_SLOTS) {
    equip[slot] = bySlot.get(equipSlotKeyOf(slot)) ?? null;
  }
  return { bag: slotKeys.map((key) => bySlot.get(key) ?? null), equip, stash };
}
