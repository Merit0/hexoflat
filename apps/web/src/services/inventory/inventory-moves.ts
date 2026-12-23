import { EQUIP_SLOTS, type TEquipSlot } from '@hexoflat/engine/abstraction/hexobject-abstraction';
import { BAG_WILL_SLOT_KEY, bagIndexOfSlotKey } from '@hexoflat/engine/inventory/bag-layout';
import type { TItemLocation } from '@hexoflat/engine/inventory/item-location';
import type { TTransferError } from '@hexoflat/engine/inventory/item-transfer';
import { HEXOBJECT_KEYS } from '@hexoflat/engine/registry/hexobjects-registry';
import { dispatchInventory, type InventoryStores } from './inventory-store-io';

export function locationOfSlotKey(slotKey: string): TItemLocation | null {
  if (slotKey.startsWith('eq:')) {
    const slot = slotKey.slice(3);
    return (EQUIP_SLOTS as readonly string[]).includes(slot)
      ? { container: 'equip', slot: slot as TEquipSlot }
      : null;
  }
  if (slotKey.startsWith('stash:')) {
    const index = Number(slotKey.slice(6));
    return Number.isInteger(index) && index >= 0 ? { container: 'stash', index } : null;
  }
  const index = bagIndexOfSlotKey(slotKey);
  return index === -1 ? null : { container: 'bag', index };
}

export function moveBySlot(
  stores: InventoryStores,
  itemId: string,
  targetSlotKey: string,
): TTransferError | null {
  const item = stores.inventory.items.find((candidate) => candidate.id === itemId);
  if (!item || item.key === HEXOBJECT_KEYS.HAND) return null;
  if (item.slotKey === targetSlotKey || targetSlotKey === BAG_WILL_SLOT_KEY) return null;
  const from = locationOfSlotKey(item.slotKey);
  const to = locationOfSlotKey(targetSlotKey);
  if (!from || !to) return null;

  const build = ({ heroId, revision }: { heroId: string; revision: number }) => ({
    type: 'MOVE_ITEM' as const,
    payload: { heroId, revision, from, to, split: false },
  });
  const context = { stashOpen: stores.stash.isOpen, battleOpen: false };

  const result = dispatchInventory(stores, build, context);
  return result.ok ? null : ((result.reason as TTransferError | undefined) ?? null);
}
