import { describe, expect, it } from 'vitest';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { NO_GEAR } from '../map/hero-fog-test-setup';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import type { Engagement } from '../squads/engagement';
import { asSquad } from '../squads/squad-state';
import { coordinateKey } from '../utils/hex-utils';
import { projectEngagementForClient, projectWorldForClient } from './client-projection';
import { serializeWorld, type ServerWorld } from './server-world';
import { createServerWorld } from './hero-presence-test-setup';
import { putTestToken, testGame } from './game-boards-test-setup';
import { tokenIdOn, tokenOn } from './token-commands';
import { servedTop } from './served-tile-test-setup';

const HERO = 'hero-1';

function battleWithHiddenGuards() {
  const world = createServerWorld('cave', 'guard-map', 'seed', HERO, NO_GEAR, testGame());
  const [first, second, outside] = world.map.tiles.filter(
    (tile) =>
      !tile.isRevealed &&
      tokenIdOn(world.map, tile) === null &&
      tokenIdOn(world.map, tile, 'COVERED') === null &&
      !tile.exit,
  );
  const ids = [first, second, outside].map((tile, index) => {
    putTestToken(
      world.map,
      tile,
      HexObjectFactory.create(
        world.map.mintTokenId(),
        index === 1 ? HEXOBJECT_KEYS.SKELETON_PACK : HEXOBJECT_KEYS.LONE_SKELETON,
        {},
      ),
    );
    asSquad(tokenOn(world.map, tile))!.creature.scouted = true;
    return tokenIdOn(world.map, tile)!;
  });
  world.engagement = {
    squadId: ids[0],
    squadIds: [ids[0], ids[1]],
    ambush: false,
    heroAt: { ...world.heroCoordinates! },
    heroIds: [HERO],
    startItems: {},
  };
  return { world, guards: [first, second], outside };
}

function projected(world: ServerWorld) {
  return projectWorldForClient(serializeWorld(world), 'PLAYER');
}

const ENGAGEMENT_FIELDS = ['ambush', 'heroAt', 'heroIds', 'startItems'];

describe('REQ-GEN-FOG-11 REQ-BT-04 an open battle sends the client no squad data', () => {
  it.skip('the engagement carries only its allowlisted fields while the squad cells stay fogged', () => {
    const { world, guards, outside } = battleWithHiddenGuards();
    const client = projected(world);
    expect(Object.keys(client.engagement!).sort()).toEqual(ENGAGEMENT_FIELDS);
    const { ambush, heroAt, heroIds, startItems, squadIds } = world.engagement!;
    expect(client.engagement).toEqual({ ambush, heroAt, heroIds, startItems });
    for (const tile of [...guards, outside]) {
      const cell = client.map.tiles.find(
        ({ coordinates }) => coordinateKey(coordinates!) === coordinateKey(tile.coordinates),
      )!;
      expect(servedTop(cell)).toBeNull();
    }
    const json = JSON.stringify(client);
    for (const id of squadIds) expect(json).not.toContain(id);
    expect(json).not.toContain((tokenOn(world.map, outside) as { id: string }).id);
    for (const key of ['members', 'creature', 'squads']) expect(json).not.toContain(`"${key}"`);
  });

  it.skip('a stored field outside the allowlist never passes and no battle gives no engagement', () => {
    const { world } = battleWithHiddenGuards();
    const stored = { ...world.engagement!, squads: [] } as Engagement;
    expect(projectEngagementForClient(stored)).not.toHaveProperty('squads');
    expect(projectEngagementForClient(null)).toBeNull();
  });
});
