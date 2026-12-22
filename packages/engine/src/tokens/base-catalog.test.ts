import { describe, expect, it } from 'vitest';
import { createTokenFactory } from './factory/create-token-factory';
import { TOKEN_CONTENT } from '../content/token-content';
import { EDimension } from '../dimensions/dimensions';

import { generateChestDrop } from '../quests/seeker-chest';
import { stockTokenSupply } from '../inventory/stock-token-supply';
import { emptyInventoryState } from '../inventory/inventory-state';

const base = TOKEN_CONTENT.baseItems[0];

describe('catalogue validation and generation context', () => {
  it.each([
    { baseItems: [base, base] },
    { baseItems: [{ ...base, type: 'unknown' }] },
    { baseItems: [{ ...base, dimension: EDimension.NOWHERE }] },
    { baseItems: [{ ...base, attributes: ['unknown'] }] },
    { baseItems: [{ ...base, attributes: ['heart', 'heart'] }] },
  ])('refuses invalid authored catalogue entries at construction', (changes) => {
    expect(() => createTokenFactory({ ...TOKEN_CONTENT, ...changes })).toThrow();
  });

  it('does not enable disabled type mechanics through a new base definition', () => {
    expect(() =>
      createTokenFactory({
        ...TOKEN_CONTENT,
        types: TOKEN_CONTENT.types.map((type) => ({ ...type, enabled: false })),
      }),
    ).toThrow('Disabled base item type');
  });

  it('requires trusted scope for quest and inventory generation', () => {
    expect(() =>
      generateChestDrop({
        seed: 'secret',
        chestHex: { columnIndex: 0, rowIndex: 0 },
        tableId: 'seeker-1-chest-loot',
      }),
    ).toThrow('DROP_CONTEXT_REQUIRED');
    expect(stockTokenSupply(emptyInventoryState('hero'), undefined)).toBeUndefined();
  });
});
