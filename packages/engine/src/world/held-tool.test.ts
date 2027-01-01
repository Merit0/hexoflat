import { describe, expect, it } from 'vitest';
import { heldToolFor } from '../inventory/apply-inventory';
import { emptyInventoryState, mintItem, type InventoryState } from '../inventory/inventory-state';
import { testItemToken } from '../tokens/item-token-test-setup';

const HERO = 'held-hero';

function axe(inventory: InventoryState) {
  const cell = mintItem(inventory, 'axe', 1);
  return { ...cell, token: testItemToken(HERO, cell.id, 'axe')! };
}

describe('the held tool of an action', () => {
  it('REQ-TOOL-WEAR-03 a tool in the bag is not a held tool', () => {
    const inventory = emptyInventoryState(HERO);
    const inBag = axe(inventory);
    inventory.bag[0] = inBag;

    expect(heldToolFor(inventory, 'axe', 'axe', inBag.id)).toMatchObject({ missing: 'axe' });
  });

  it('REQ-TOOL-WEAR-03 an active tool in the bag blocks an action of the hand', () => {
    const inventory = emptyInventoryState(HERO);
    const inBag = axe(inventory);
    inventory.bag[0] = inBag;

    expect(heldToolFor(inventory, 'hand', 'axe', inBag.id)).toMatchObject({ missing: 'axe' });
  });

  it('REQ-TOOL-WEAR-03 another held axe does not stand in for the axe in the bag', () => {
    const inventory = emptyInventoryState(HERO);
    const inBag = axe(inventory);
    inventory.bag[0] = inBag;
    inventory.equip.weapon = axe(inventory);

    expect(heldToolFor(inventory, 'axe', 'axe', inBag.id)).toMatchObject({ missing: 'axe' });
  });
});
