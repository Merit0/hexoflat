import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { emptyProgressState } from '../aggregates/progress-state';
import { EHexActionType } from '../enums/hex-action-type';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { emptyInventoryState } from '../inventory/inventory-state';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import HexMapModel from '../map/models/hex-map-model';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { coordinateKey, getHexNeighbors } from '../utils/hex-utils';
import { fixtureTokenId } from '../boards/token-ids-test-setup';
import { NO_GEAR } from '../map/hero-fog-test-setup';
import { applyEffectsCommand } from '../effects/apply-effects';
import { projectDiffsForClient, projectWorldForClient } from './client-projection';

import { createServerWorld } from './hero-presence-test-setup';
import { deserializeWorld, serializeWorld, type ServerWorld } from './server-world';
import { applyTileDiffs, diffTiles, snapshotTiles, type TileDiff } from './tile-diff';
import { MOVE_FROM, MOVE_TO, moveScene, tileOf } from './tile-diff-test-setup';
import { actWorld, stepWorld, type WorldRun } from './world-commands';
import { putTestToken, testGame } from './game-boards-test-setup';
import { tokenIdOn, tokenOn } from './token-commands';
import { boardFromJson } from './game-boards';

const HERO = 'hero-1';
const SEED = 'tile-diff-seed';

function run(world: ServerWorld): WorldRun {
  return {
    world,
    progress: emptyProgressState(HERO),
    inventory: emptyInventoryState(HERO),
    heroId: HERO,
    now: 1_000,
  };
}

function clientCopy(world: ServerWorld): ServerWorld {
  return deserializeWorld(JSON.parse(JSON.stringify(serializeWorld(world))), 0, testGame());
}

function apply(map: HexMapModel, diffs: readonly TileDiff[]) {
  return applyTileDiffs(map, diffs);
}

function hashOf(map: HexMapModel): string {
  return createHash('sha256').update(JSON.stringify(map.toJSON())).digest('hex');
}

function freeNeighbour(world: ServerWorld): IHexCoordinates {
  const free = getHexNeighbors(world.heroCoordinates!).find((at) => {
    const tile = world.map.tiles.find((t) => coordinateKey(t.coordinates) === coordinateKey(at));
    return (
      !!tile && tile.isRevealed && tokenIdOn(world.map, tile) === null && tile.terrain === 'ground'
    );
  });
  if (!free) throw new Error('no free neighbour');
  return free;
}

function stepScene() {
  const world = createServerWorld('silesia', 'map-diff', SEED, HERO, NO_GEAR, testGame());
  const copy = clientCopy(world);
  const outcome = stepWorld(run(world), freeNeighbour(world));
  if (!outcome.ok) throw new Error(outcome.code);
  return { server: outcome.world.map, copy: copy.map, diffs: outcome.tileDiffs };
}

function chestScene() {
  const world = createServerWorld('camping', 'map-chest', SEED, HERO, NO_GEAR, testGame());
  const chest = freeNeighbour(world);
  putTestToken(
    world.map,
    tileOf(world.map, chest),
    HexObjectFactory.create(fixtureTokenId(HEXOBJECT_KEYS.CHEST, chest), HEXOBJECT_KEYS.CHEST),
  );
  const copy = clientCopy(world);
  const outcome = actWorld(run(world), {
    heroId: HERO,
    coordinates: chest,
    actionType: EHexActionType.OPEN,
    toolKey: HEXOBJECT_KEYS.HAND,
    now: 1_000,
  });
  if (!outcome.ok) throw new Error(outcome.code);
  return { server: outcome.world.map, copy: copy.map, diffs: outcome.tileDiffs };
}

function hiddenScene() {
  const world = createServerWorld('silesia', 'map-hidden', SEED, HERO, NO_GEAR, testGame());
  const at = freeNeighbour(world);
  const client = () =>
    boardFromJson(projectWorldForClient(serializeWorld(world), 'PLAYER').map, 0, {
      tokens: testGame().tokens,
    });
  const copy = client();
  const before = snapshotTiles(world.map);
  putTestToken(
    world.map,
    tileOf(world.map, at),
    HexObjectFactory.create(fixtureTokenId(HEXOBJECT_KEYS.SWORD, at), HEXOBJECT_KEYS.SWORD),
    'COVERED',
  );
  const blocked = projectDiffsForClient(diffTiles(before, world.map), 'UNFOGGED');
  apply(copy, blocked);
  const beforeRemoval = snapshotTiles(world.map);
  applyEffectsCommand(
    { map: world.map, heroes: {} },
    { type: 'APPLY_EFFECTS', payload: { effects: [{ effectId: 'remove-object', target: at }] } },
  );
  return {
    server: client(),
    copy,
    diffs: projectDiffsForClient(diffTiles(beforeRemoval, world.map), 'UNFOGGED'),
  };
}

const SCENES = { step: stepScene, chest: chestScene, hidden: hiddenScene };

describe('TILE-DIFF characterization: the client board after applying diffs', () => {
  it.skip.each(Object.keys(SCENES) as (keyof typeof SCENES)[])(
    'TILE-DIFF %s: the copy equals the server board and keeps its toJSON',
    (name) => {
      const { server, copy, diffs } = SCENES[name]();
      const changed = apply(copy, diffs);
      expect(changed).toEqual(diffs.map(({ coordinates }) => coordinates));
      expect(copy.toJSON()).toEqual(server.toJSON());
      expect(hashOf(copy)).toMatchSnapshot();
    },
  );

  it.skip.each(Object.keys(SCENES) as (keyof typeof SCENES)[])(
    'TILE-DIFF %s: the same diff applied twice gives the same toJSON',
    (name) => {
      const { server, copy, diffs } = SCENES[name]();
      apply(copy, diffs);
      apply(copy, diffs);
      expect(copy.toJSON()).toEqual(server.toJSON());
    },
  );

  it.skip('TILE-DIFF move: a token moved 4:1 → 1:0 keeps its id and instance in any tile order', () => {
    for (const order of ['server', 'reversed'] as const) {
      const { server, copy, diffs } = moveScene();
      const token = tokenOn(copy, tileOf(copy, MOVE_FROM));
      apply(copy, order === 'server' ? diffs : [...diffs].reverse());
      expect(tokenOn(copy, tileOf(copy, MOVE_TO))).toBe(token);
      expect(copy.toJSON()).toEqual(server.toJSON());
    }
  });
});
