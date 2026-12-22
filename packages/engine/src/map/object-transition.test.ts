import { hideCells, exploreCells } from '../world/exploration-test-setup';
import { describe, expect, it } from 'vitest';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { HEXOBJECT_KEYS as K } from '../registry/hexobjects-registry';
import { EHexActionType as A } from '../enums/hex-action-type';
import { createServerWorld } from '../world/hero-presence-test-setup';
import { getHexNeighbors } from '../utils/hex-utils';
import {
  TRANSITION_REFUSAL_MESSAGES,
  objectActionDestination,
  objectTransitionRefusal,
} from './object-transition';
import { NO_GEAR } from '../world/hero-sight-test-setup';
import { fixtureTokenId } from '../world/token-ids-test-setup';
import { putTestToken, testGame } from '../world/game-boards-test-setup';
import { tokenOn } from '../world/token-commands';

describe('object action destinations', () => {
  it.each([
    [
      K.CAVE_ENTRANCE,
      A.ENTER,
      {
        type: 'WORLD',
        transition: {
          from: ['surface'],
          to: { source: 'DELVE' },
          arrival: 'VISIT',
          crossesDimension: true,
        },
      },
    ],
    [
      K.CAMPING_ENTRANCE,
      A.ENTER,
      {
        type: 'WORLD',
        transition: {
          from: ['surface'],
          to: { source: 'BOARD', board: 'camping' },
          arrival: 'RETURN_GATE',
        },
      },
    ],
    [K.TREASURE_MAP, A.OPEN, { type: 'QUEST', mapKey: 'treasure-seeker-map' }],
    [K.SKELETON_PACK, A.ATTACK, { type: 'BATTLE' }],
    [K.SKELETON_PACK, A.SCOUT, null],
    [K.TREASURE_MAP, A.ENTER, null],
  ] as const)('resolves %s / %s without changing its object category', (key, action, expected) => {
    const object = HexObjectFactory.create(
      fixtureTokenId(key, { columnIndex: 0, rowIndex: 0 }),
      key,
    );
    expect(objectActionDestination(object, action)).toEqual(expected);
  });

  it('checks visibility, distance, battle and tool without mutating the map', () => {
    const world = createServerWorld('silesia', 'map', 'seed', 'hero', NO_GEAR, testGame());
    const tile = world.map.cells[0];
    putTestToken(
      world.map,
      tile,
      HexObjectFactory.create(fixtureTokenId(K.TREASURE_MAP, tile.coordinates), K.TREASURE_MAP),
    );
    exploreCells(world.map, tile.coordinates);
    const hero = getHexNeighbors(tile.coordinates)[0];
    const check = (tool = K.HAND as typeof K.HAND | typeof K.SWORD) =>
      objectTransitionRefusal(world.map, tile, hero, false, A.OPEN, tool);
    expect(check()).toBeNull();
    expect(check(K.SWORD)).toBe('INVALID_ACTION');
    expect(objectTransitionRefusal(world.map, tile, hero, true, A.OPEN, K.HAND)).toBe(
      'BATTLE_OPEN',
    );
    expect(objectTransitionRefusal(world.map, tile, null, false, A.OPEN, K.HAND)).toBe(
      'NO_POSITION',
    );
    expect(objectTransitionRefusal(world.map, tile, tile.coordinates, false, A.OPEN, K.HAND)).toBe(
      'TOO_FAR',
    );
    hideCells(world.map, tile.coordinates);
    expect(check()).toBe('HIDDEN');
    expect(tokenOn(world.map, tile)!.hexobjectKey).toBe(K.TREASURE_MAP);
  });

  it('words every refusal for the player instead of showing its code', () => {
    for (const [code, message] of Object.entries(TRANSITION_REFUSAL_MESSAGES)) {
      expect(message).not.toBe(code);
      expect(message).toMatch(/^[A-Z][a-z].*[.!]$/);
    }
  });
});
