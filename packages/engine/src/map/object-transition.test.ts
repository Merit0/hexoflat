import { describe, expect, it } from 'vitest';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { HEXOBJECT_KEYS as K } from '../registry/hexobjects-registry';
import { EHexActionType as A } from '../enums/hex-action-type';
import { objectActionDestination } from './object-transition';
import { fixtureTokenId } from '../world/token-ids-test-setup';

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
});
