import { expect, it } from 'vitest';
import { EHexActionType } from '../enums/hex-action-type';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { isEnterableTile } from '../hero-movement/move-planner';

import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { getHexNeighbors, coordinateKey } from '../utils/hex-utils';
import { projectWorldForClient } from '../world/client-projection';
import { inside } from '../world/delve-world-test-setup';
import { deserializeWorld, serializeWorld } from '../world/server-world';
import { travelWorld } from '../world/travel';
import { actWorld } from '../world/world-commands';
import { applyEffectsCommand } from './apply-effects';
import { fixtureTokenId } from '../boards/token-ids-test-setup';
import { putTestToken, testGame } from '../world/game-boards-test-setup';

import { tokenIdOn, tokenOn } from '../world/token-commands';
import { teleportHero } from '../world/hero-presence-test-setup';

it.skip('reveal-object makes the saved descent visible and usable through the ordinary gate command', () => {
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
        near.includes(coordinateKey(candidate.coordinates)) &&
        tokenIdOn(world.map, candidate) === null,
    )!.coordinates,
  );
  tile.isRevealed = true;
  const via = { kind: 'gate', coordinates } as const;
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

  expect(travelWorld(run, via).ok).toBe(true);
});

it.skip('hidden objects block movement on the server without exposing their state in snapshots', () => {
  const { run } = inside();
  const tile = run.world.map.tiles.find(
    (candidate) => candidate.isRevealed && tokenIdOn(run.world.map, candidate) === null,
  )!;
  const { coordinates } = tile;
  expect(isEnterableTile(run.world.map, coordinates)).toBe(true);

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
  const projected = projectWorldForClient(serializeWorld(run.world), 'PLAYER');
  expect(
    projected.cells.find((cell) => coordinateKey(cell.coordinates) === coordinateKey(coordinates)),
  ).not.toHaveProperty('movementBlocked');

  applyEffectsCommand(
    { map: run.world.map, heroes: {} },
    {
      type: 'APPLY_EFFECTS',
      payload: { effects: [{ effectId: 'remove-object', target: coordinates }] },
    },
  );
  expect(isEnterableTile(run.world.map, coordinates)).toBe(true);
});
