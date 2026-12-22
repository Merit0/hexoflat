import { describe, expect, it } from 'vitest';
import { locationOfSlotKey } from './inventory-moves';

describe('locationOfSlotKey', () => {
  it('maps bag cells, hands and stash cells and rejects anything else', () => {
    expect(locationOfSlotKey('r0c1')).toEqual({ container: 'bag', index: 0 });
    expect(locationOfSlotKey('eq:shield')).toEqual({ container: 'equip', slot: 'shield' });
    expect(locationOfSlotKey('stash:7')).toEqual({ container: 'stash', index: 7 });
    for (const bad of ['r0c0', 'r2c4', 'eq:tail', 'stash:x', 'nope']) {
      expect(locationOfSlotKey(bad)).toBeNull();
    }
  });
});
