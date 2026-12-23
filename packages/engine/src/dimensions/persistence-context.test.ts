import { describe, expect, it } from 'vitest';
import { ETokenType } from '../abstraction/hexobject-abstraction';
import { emptyInventoryState, mintItem } from '../inventory/inventory-state';
import { sampleToken } from '../tokens/token-test-setup';
import { serializeState, deserializeState } from '../commands/snapshot';

import { testBoard, testGame } from '../world/game-boards-test-setup';

describe('D5 persistence source and identity', () => {
  it('preserves owned attributes, ids and generator versions through snapshots', () => {
    const map = testBoard({ id: 'dimension-save', width: 2, height: 1 });
    const token = sampleToken({
      tokenType: ETokenType.SPARK,
      mapTier: 4,
      generatorVersion: 2,
      attributes: [{ key: 'wisdom', value: 2 }],
    });
    const inventory = emptyInventoryState('hero');
    inventory.equip.weapon = { ...mintItem(inventory, 'sword', 1), token };
    const payload = serializeState({ map, heroes: {}, inventory });
    const restored = deserializeState(payload, testGame());
    expect(restored.inventory!.equip.weapon!.token).toEqual(token);
    expect(deserializeState(serializeState(restored), testGame()).inventory).toEqual(
      restored.inventory,
    );
  });
});
