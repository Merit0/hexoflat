import { describe, expect, it } from 'vitest';
import { ETokenType } from '../abstraction/hexobject-abstraction';

import { cloneWorldField } from '../quests/cloned-field';
import { seekerFieldSchema } from '../quests/quest-state';
import { deserializeWorld, serializeWorld, worldDropContext } from '../world/server-world';
import { createServerWorld } from '../world/hero-presence-test-setup';
import { NO_GEAR } from '../map/hero-fog-test-setup';
import { testGame } from '../world/game-boards-test-setup';

describe('captured dimension context', () => {
  it('preserves a world and cloned quest source through descriptor changes and reload', () => {
    const world = createServerWorld(
      'cave',
      'source-map',
      'source-seed',
      'hero',
      NO_GEAR,
      testGame(),
    );
    world.dropContext = { tokenType: ETokenType.GLOOM, mapTier: 3 };
    const field = cloneWorldField(world, world.heroCoordinates!);
    world.descriptor = null;
    const restored = deserializeWorld(
      JSON.parse(JSON.stringify(serializeWorld(world))),
      testGame(),
    );
    expect(worldDropContext(restored)).toEqual({ tokenType: 'gloom', mapTier: 3 });
    const savedField = seekerFieldSchema.parse(JSON.parse(JSON.stringify(field)));
    savedField.mapTier = 1;
    expect(savedField.dropContext!).toEqual({ tokenType: 'gloom', mapTier: 3 });
    expect(
      worldDropContext(
        createServerWorld('camping', 'camp', 'source-seed', 'hero', NO_GEAR, testGame()),
      ).tokenType,
    ).toBe('idol');
    expect(savedField.dropContext!.tokenType).toBe('gloom');
  });

  it('rejects a projection missing its captured source', () => {
    const saved = serializeWorld(
      createServerWorld('cave', 'old-map', 'source-seed', 'hero', NO_GEAR, testGame()),
    );
    expect(() => deserializeWorld({ ...saved, dropContext: undefined }, testGame())).toThrow();
  });
});
