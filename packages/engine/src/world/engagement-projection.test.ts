import { describe, expect, it } from 'vitest';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { NO_GEAR } from '../map/hero-fog-test-setup';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import type { Engagement } from '../squads/engagement';
import { heroBattleCreature, planListedSquadBattle, planSquadBattle } from '../squads/squad-battle';
import { asSquad } from '../squads/squad-state';
import { coordinateKey } from '../utils/hex-utils';
import { projectEngagementForViewer, projectWorldForClient } from './client-projection';
import { serializeWorld, type ServerWorld } from './server-world';
import { createServerWorld } from './open-board';

const HERO = 'hero-1';
const OTHER = 'hero-2';

function battleWithHiddenGuards() {
  const world = createServerWorld('cave', 'guard-map', 'seed', HERO, NO_GEAR);
  const [first, second, outside] = world.map.tiles.filter(
    (tile) => !tile.isRevealed && !tile.hexobject && !tile.hiddenObject && !tile.exit,
  );
  const ids = [first, second, outside].map((tile, index) => {
    tile.hexobject = HexObjectFactory.create(
      index === 1 ? HEXOBJECT_KEYS.SKELETON_PACK : HEXOBJECT_KEYS.LONE_SKELETON,
      tile.coordinates,
      {},
      world.map.mintTokenId(),
    );
    asSquad(tile.hexobject)!.creature.scouted = true;
    return tile.hexobject.id;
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

function projected(world: ServerWorld, viewer: string | null) {
  return projectWorldForClient(serializeWorld(world), 'PLAYER', viewer);
}

const heroes = [heroBattleCreature({ id: HERO, hearts: 3, weapon: null, shield: null, bag: [] })];

describe('REQ-GEN-FOG-11 the squads of an open battle reach only its heroes', () => {
  it('the battle hero gets every engaged squad while their cells stay fogged', () => {
    const { world, guards, outside } = battleWithHiddenGuards();
    const client = projected(world, HERO);
    const squads = client.engagement!.squads!;
    expect(squads.map(({ coordinates }) => coordinateKey(coordinates))).toEqual(
      guards.map(({ coordinates }) => coordinateKey(coordinates)),
    );
    expect(squads.map(({ hexobject }) => (hexobject as { id: string }).id)).toEqual(
      client.engagement!.squadIds,
    );
    for (const tile of [...guards, outside]) {
      const cell = client.map.tiles.find(
        ({ coordinates }) => coordinateKey(coordinates!) === coordinateKey(tile.coordinates),
      )!;
      expect(cell.hexobject).toBeNull();
    }
    expect(JSON.stringify(client)).not.toContain((outside.hexobject as { id: string }).id);
    expect(projectEngagementForViewer(world, HERO)).toEqual(client.engagement);
  });

  it('a hero outside the battle and a world without a battle get no squads', () => {
    const { world } = battleWithHiddenGuards();
    expect(projected(world, OTHER).engagement).not.toHaveProperty('squads');
    expect(projected(world, null).engagement).not.toHaveProperty('squads');
    world.engagement = null;
    expect(projectEngagementForViewer(world, HERO)).toBeNull();
  });

  it('a stored engagement never passes squads through', () => {
    const { world } = battleWithHiddenGuards();
    const stored = { ...world.engagement!, squads: [] } as Engagement;
    expect(projectEngagementForViewer({ ...world, engagement: stored }, OTHER)).not.toHaveProperty(
      'squads',
    );
  });

  it('the client plans the same deployment from the listed squads as the server from its map', () => {
    const { world } = battleWithHiddenGuards();
    const listed = projected(world, HERO).engagement!;
    expect(planListedSquadBattle(listed, heroes)).toEqual(
      planSquadBattle(world.map, world.engagement!, heroes),
    );
    expect(
      planListedSquadBattle({ ...listed, squads: listed.squads!.slice(1) }, heroes),
    ).toBeNull();
  });
});
