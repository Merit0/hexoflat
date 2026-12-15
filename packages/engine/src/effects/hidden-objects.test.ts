import { expect, it } from 'vitest';
import { EHexActionType } from '../enums/hex-action-type';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { isEnterableTile } from '../hero-movement/move-planner';
import HexMapModel from '../map/models/hex-map-model';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { getHexNeighbors, coordinateKey } from '../utils/hex-utils';
import { projectDiffsForClient, projectWorldForClient } from '../world/client-projection';
import { inside } from '../world/delve-world-test-setup';
import { deserializeWorld, serializeWorld } from '../world/server-world';
import { applyTileDiffs, diffTiles, snapshotTiles } from '../world/tile-diff';
import { travelWorld } from '../world/travel';
import { actWorld } from '../world/world-commands';
import { applyEffectsCommand } from './apply-effects';
import { fixtureTokenId } from '../boards/token-ids-test-setup';
import { putTestToken, testGame, testTokens } from '../world/game-boards-test-setup';
import { GameBoards } from '../world/game-boards';
import { tokenOn } from '../world/token-commands';
import { teleportHero } from '../world/hero-presence-test-setup';

it('reveal-object makes the saved descent visible and usable through the ordinary gate command', () => {
  const { run } = inside();
  run.world = deserializeWorld(
    JSON.parse(JSON.stringify(serializeWorld(run.world))),
    0,
    testGame(),
  );
  const { world } = run;
  const tile = world.map.tiles.find((tile) => tokenOn(world.map, tile, 'COVERED'))!;
  const coordinates = tile.coordinates;
  const near = getHexNeighbors(coordinates).map(coordinateKey);
  teleportHero(
    world,
    world.map.tiles.find(
      (candidate) =>
        near.includes(coordinateKey(candidate.coordinates)) && candidate.tokenId === null,
    )!.coordinates,
  );
  tile.isRevealed = true;
  const via = { kind: 'gate', coordinates } as const;
  const before = snapshotTiles(world.map);
  const sent = projectWorldForClient(serializeWorld(world), 'PLAYER');
  expect(JSON.stringify(sent)).not.toContain(HEXOBJECT_KEYS.DELVE_DESCENT);
  expect(travelWorld(run, via)).toMatchObject({ ok: false, code: 'NOT_A_GATE' });
  expect(
    actWorld(run, {
      actionType: EHexActionType.ENTER,
      toolKey: HEXOBJECT_KEYS.HAND,
      coordinates,
      heroId: run.heroId,
      now: run.now,
    }).ok,
  ).toBe(false);

  applyEffectsCommand(
    { map: world.map, heroes: {} },
    {
      type: 'APPLY_EFFECTS',
      payload: { effects: [{ effectId: 'reveal-object', target: coordinates }] },
    },
  );

  const diffs = projectDiffsForClient(diffTiles(before, world.map), 'UNFOGGED');
  expect(diffs).toMatchObject([
    { coordinates, tile: { hexobject: { hexobjectKey: HEXOBJECT_KEYS.DELVE_DESCENT } } },
  ]);
  expect(diffs[0].tile).not.toHaveProperty('hiddenObject');
  expect(travelWorld(run, via).ok).toBe(true);
});

it('hidden objects without a cover block movement in snapshots and tile diffs without exposing the object', () => {
  const { run } = inside();
  const tile = run.world.map.tiles.find(
    (candidate) => candidate.isRevealed && candidate.tokenId === null,
  )!;
  const { coordinates } = tile;
  const before = snapshotTiles(run.world.map);
  const clientMap = HexMapModel.fromJSON(
    projectWorldForClient(serializeWorld(run.world), 'PLAYER').map,
    0,
    { tokens: testTokens() },
  );
  expect(isEnterableTile(clientMap, coordinates)).toBe(true);

  putTestToken(
    run.world.map,
    tile,
    HexObjectFactory.create(
      fixtureTokenId(HEXOBJECT_KEYS.SWORD, coordinates),
      HEXOBJECT_KEYS.SWORD,
    ),
    'COVERED',
  );
  expect(isEnterableTile(run.world.map, coordinates)).toBe(false);
  const blocked = projectDiffsForClient(diffTiles(before, run.world.map), 'UNFOGGED');
  expect(blocked).toMatchObject([
    { coordinates, tile: { hexobject: null, movementBlocked: true } },
  ]);
  expect(blocked[0].tile).not.toHaveProperty('hiddenObject');
  applyTileDiffs(clientMap, blocked, GameBoards.ofBoard(clientMap));
  expect(isEnterableTile(clientMap, coordinates)).toBe(false);
  const projected = HexMapModel.fromJSON(
    projectWorldForClient(serializeWorld(run.world), 'PLAYER').map,
    0,
    { tokens: testTokens() },
  );
  expect(isEnterableTile(projected, coordinates)).toBe(false);

  const beforeRemoval = snapshotTiles(run.world.map);
  applyEffectsCommand(
    { map: run.world.map, heroes: {} },
    {
      type: 'APPLY_EFFECTS',
      payload: { effects: [{ effectId: 'remove-object', target: coordinates }] },
    },
  );
  applyTileDiffs(
    clientMap,
    projectDiffsForClient(diffTiles(beforeRemoval, run.world.map), 'UNFOGGED'),
    GameBoards.ofBoard(clientMap),
  );
  expect(isEnterableTile(clientMap, coordinates)).toBe(true);
});
