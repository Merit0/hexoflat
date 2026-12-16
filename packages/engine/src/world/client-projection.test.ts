import { beforeAll, describe, expect, it } from 'vitest';
import { cosmeticSeedFor, projectWorldForClient } from './client-projection';
import { clientWorldSnapshotSchema, serializeWorld } from './server-world';
import { createServerWorld } from './hero-presence-test-setup';
import { NO_GEAR } from '../map/hero-fog-test-setup';
import { putTestToken, testGame } from './game-boards-test-setup';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { fixtureTokenId } from '../boards/token-ids-test-setup';
import { coordinateKey } from '../utils/hex-utils';
import { tokenIdOn } from './token-commands';
import { servedTop } from './served-tile-test-setup';

function expectEngagementProjection() {
  const world = createServerWorld(
    'cave',
    'engagement-map',
    'expedition',
    'hero-1',
    NO_GEAR,
    testGame(),
  );
  const tile = world.map.tiles.find(
    (tile) => tile.terrain === 'ground' && !tokenIdOn(world.map, tile),
  )!;
  const key = HEXOBJECT_KEYS.LONE_SKELETON;
  const id = fixtureTokenId(key, tile.coordinates);
  putTestToken(world.map, tile, HexObjectFactory.create(id, key));
  const publicEngagement = {
    ambush: true,
    heroAt: { ...world.heroCoordinates! },
    heroIds: ['hero-1'],
    startItems: {},
  };
  world.engagement = { ...publicEngagement, squadId: id, squadIds: [id] };
  const at = coordinateKey(tile.coordinates);
  for (const isRevealed of [true, false]) {
    tile.isRevealed = isRevealed;
    const snapshot = projectWorldForClient(serializeWorld(world), 'PLAYER');
    expect(
      servedTop(
        snapshot.map.tiles.find(
          ({ coordinates }) => coordinates && coordinateKey(coordinates) === at,
        ),
      )?.id === id,
    ).toBe(isRevealed);
    expect(snapshot.engagement).toEqual(publicEngagement);
    expect(clientWorldSnapshotSchema.parse(snapshot).engagement).toEqual(publicEngagement);
  }
}

describe.skip('what the client sees of a world seed', () => {
  let world = {} as ReturnType<typeof createServerWorld>;
  let sent = {} as ReturnType<typeof projectWorldForClient>;
  beforeAll(() => {
    world = createServerWorld('cave', 'map-1', 'expedition-secret', 'hero-1', NO_GEAR, testGame());
    sent = projectWorldForClient(serializeWorld(world), 'PLAYER');
  });

  it('hides the seed and omits squad ids from visible and fogged engagements', () => {
    expect(sent.worldSeed).toBe(cosmeticSeedFor(world.worldSeed));
    expect(sent.worldSeed).not.toBe(world.worldSeed);
    expect(JSON.stringify(sent)).not.toContain(world.worldSeed);
    expect(JSON.stringify(sent)).not.toContain('expedition-secret');
    expectEngagementProjection();
  });

  it('hides the descriptor seed the same way and keeps the rest of the descriptor', () => {
    const original = world.descriptor as { seed?: string } | null;
    const shown = sent.descriptor as { seed?: string } | null;
    if (original?.seed) {
      expect(shown?.seed).toBe(cosmeticSeedFor(original.seed));
      expect(shown?.seed).not.toBe(original.seed);
    }
    expect({ ...shown, seed: undefined }).toEqual({ ...original, seed: undefined });
  });

  it('is stable for one map and differs between maps', () => {
    const again = projectWorldForClient(serializeWorld(world), 'PLAYER');
    const other = projectWorldForClient(
      serializeWorld(
        createServerWorld('cave', 'map-2', 'expedition-secret', 'hero-1', NO_GEAR, testGame()),
      ),
      'PLAYER',
    );
    expect(again.worldSeed).toBe(sent.worldSeed);
    expect(other.worldSeed).not.toBe(sent.worldSeed);
  });
});
