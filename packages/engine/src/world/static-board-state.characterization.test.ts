import { describe, expect, it } from 'vitest';
import { NO_GEAR } from '../map/hero-fog-test-setup';
import { projectWorldForClient } from './client-projection';
import { serializeWorld, type ServerWorld } from './server-world';
import { deserializeWorldDocument, serializeWorldDocument } from './static-board-document';
import { STATIC_BOARDS } from './static-board-test-setup';
import { testGame } from './game-boards-test-setup';
import { createServerWorld } from './hero-presence-test-setup';

function snapshotOf(world: ServerWorld) {
  return {
    projection: projectWorldForClient(serializeWorld(world), 'PLAYER'),
    hero: world.heroCoordinates,
  };
}

function reload(world: ServerWorld): ServerWorld {
  const stored = JSON.parse(JSON.stringify(serializeWorldDocument(world))) as unknown;
  return deserializeWorldDocument(stored, { sight: NO_GEAR, game: testGame() });
}

describe('STATIC-BOARD:state a static board survives save and load', () => {
  it.each(STATIC_BOARDS)(
    'STATIC-BOARD:state %s shows the same projection and hero after save and load',
    (key) => {
      const world = createServerWorld(key, key, 'seed', 'hero', NO_GEAR, testGame());
      const before = snapshotOf(world);
      const loaded = reload(world);
      expect(snapshotOf(loaded)).toEqual(before);
      const again = reload(loaded);
      expect(snapshotOf(again)).toEqual(before);
    },
  );
});
