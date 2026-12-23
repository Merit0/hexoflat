import { deserializeWorldDocument } from '../world/static-board-document';
import { savedBoardOf, reloadedWorld } from '../world/saved-board-test-setup';
import { describe, expect, it } from 'vitest';
import { ETokenType } from '../abstraction/hexobject-abstraction';
import { worldDropContext } from '../world/server-world';
import { createServerWorld } from '../world/hero-presence-test-setup';
import { NO_GEAR } from '../world/hero-sight-test-setup';
import { testGame } from '../world/game-boards-test-setup';

describe('captured dimension context', () => {
  it('preserves a world source through descriptor changes and reload', () => {
    const world = createServerWorld(
      'cave',
      'source-map',
      'source-seed',
      'hero',
      NO_GEAR,
      testGame(),
    );
    world.dropContext = { tokenType: ETokenType.GLOOM, mapTier: 3 };
    world.descriptor = null;
    const restored = reloadedWorld(world);
    expect(worldDropContext(restored)).toEqual({ tokenType: 'gloom', mapTier: 3 });
    expect(
      worldDropContext(
        createServerWorld('camping', 'camp', 'source-seed', 'hero', NO_GEAR, testGame()),
      ).tokenType,
    ).toBe('idol');
  });

  it('rejects a projection missing its captured source', () => {
    const saved = savedBoardOf(
      createServerWorld('cave', 'old-map', 'source-seed', 'hero', NO_GEAR, testGame()),
    );
    const document = { ...(saved.document as object), dropContext: undefined };
    expect(() =>
      deserializeWorldDocument({ ...saved, document }, { sight: NO_GEAR, game: testGame() }),
    ).toThrow(expect.objectContaining({ code: 'SAVE_DOCUMENT_INVALID' }));
  });
});
