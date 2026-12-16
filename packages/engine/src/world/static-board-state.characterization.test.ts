import { describe, expect, it } from 'vitest';
import { NO_GEAR } from '../map/hero-fog-test-setup';
import { EHexCollision } from '../abstraction/hexobject-abstraction';
import { projectWorldForClient } from './client-projection';
import { serializeWorld, type ServerWorld } from './server-world';
import { deserializeWorldDocument, serializeWorldDocument } from './static-board-document';
import { playStaticBoard, STATIC_BOARDS, type Session } from './static-board-test-setup';
import { testGame } from './game-boards-test-setup';
import { tokenOn } from './token-commands';

function snapshotOf(world: ServerWorld) {
  return {
    projection: projectWorldForClient(serializeWorld(world), 'PLAYER'),
    hero: world.heroCoordinates,
  };
}

function reload(session: Session): ServerWorld {
  const stored = JSON.parse(JSON.stringify(serializeWorldDocument(session.world))) as unknown;
  return deserializeWorldDocument(stored, { now: session.now, sight: NO_GEAR, game: testGame() });
}

describe('STATIC-BOARD:state a played static board survives save and load', () => {
  it.skip.each(STATIC_BOARDS)('STATIC-BOARD:state %s plays the scripted commands', (key) => {
    const { log, world } = playStaticBoard(key);
    expect(log).toMatchSnapshot();
    expect(
      world.map.tiles.some((tile) => tokenOn(world.map, tile)?.collision === EHexCollision.SOLID),
    ).toBe(true);
  });

  it.skip.each(STATIC_BOARDS)(
    'STATIC-BOARD:state %s shows the same projection and hero after save and load',
    (key) => {
      const session = playStaticBoard(key);
      const before = snapshotOf(session.world);
      const loaded = reload(session);
      expect(snapshotOf(loaded)).toEqual(before);
      const again = reload({ ...session, world: loaded });
      expect(snapshotOf(again)).toEqual(before);
    },
  );
});
