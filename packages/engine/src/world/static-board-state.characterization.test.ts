import { heroCellOf } from './hero-presence';
import { describe, expect, it } from 'vitest';
import { NO_GEAR } from './hero-sight-test-setup';
import { projectWorldForClient } from './client-projection';
import { type ServerWorld } from './server-world';
import { reloadedWorld } from './saved-board-test-setup';
import { STATIC_BOARDS } from './static-board-test-setup';
import { testGame } from './game-boards-test-setup';
import { createServerWorld } from './hero-presence-test-setup';

function snapshotOf(world: ServerWorld) {
  return {
    projection: projectWorldForClient(world, 'PLAYER'),
    hero: heroCellOf(world),
  };
}

describe('STATIC-BOARD:state a static board survives save and load', () => {
  it.each(STATIC_BOARDS)(
    'STATIC-BOARD:state %s shows the same projection and hero after save and load',
    (key) => {
      const world = createServerWorld(key, key, 'seed', 'hero', NO_GEAR, testGame());
      const before = snapshotOf(world);
      const loaded = reloadedWorld(world);
      expect(snapshotOf(loaded)).toEqual(before);
      const again = reloadedWorld(loaded);
      expect(snapshotOf(again)).toEqual(before);
    },
  );
});
