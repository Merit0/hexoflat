import type { DomainEvent } from '../commands/types';
import { grantToDraft, type IInventoryDraft } from '../inventory/apply-stock';
import {
  nextItemId,
  type InventoryState,
  type InventoryStateItem,
} from '../inventory/inventory-state';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';

const KEY = HEXOBJECT_KEYS.DELVE_KEY;

export function grantDelveKey(draft: IInventoryDraft, mapId: string): boolean {
  if (!draft.current) return false;
  const id = nextItemId(draft.current);
  if (!grantToDraft(draft, KEY, 1, 'loot')) return false;
  const key = draft.current?.bag.find((item) => item?.id === id);
  if (!key) throw new Error('Missing granted delve key');
  key.delveMapId = mapId;
  return true;
}

export function carriedDelveKey(
  inventory: InventoryState,
  mapId: string,
): InventoryStateItem | undefined {
  return inventory.bag.find((item) => item?.key === KEY && item.delveMapId === mapId) ?? undefined;
}

function removeKeys(
  inventory: InventoryState,
  remove: (cell: InventoryStateItem) => boolean,
  events: DomainEvent[],
): InventoryState {
  let removed = 0;
  const keep = (cell: InventoryStateItem | null) => {
    if (cell?.key !== KEY || !remove(cell)) return cell;
    removed += cell.amount;
    return null;
  };
  const bag = inventory.bag.map(keep);
  const cells = inventory.stash.cells.map(keep);
  if (!removed) return inventory;
  const { heroId } = inventory;
  const revision = inventory.revision + 1;
  events.push(
    { type: 'ITEM_CONSUMED', payload: { heroId, key: KEY, amount: removed } },
    { type: 'INVENTORY_CHANGED', payload: { heroId, revision } },
  );
  return { ...inventory, bag, stash: { ...inventory.stash, cells }, revision };
}

export function consumeDelveKey(
  inventory: InventoryState,
  key: InventoryStateItem,
  events: DomainEvent[],
): InventoryState {
  return removeKeys(inventory, (cell) => cell.id === key.id, events);
}

export function discardClosedDelveKeys(
  inventory: InventoryState,
  removedMaps: readonly string[],
  events: DomainEvent[],
): InventoryState {
  if (!removedMaps.length) return inventory;
  return removeKeys(
    inventory,
    (cell) => !!cell.delveMapId && removedMaps.includes(cell.delveMapId),
    events,
  );
}
