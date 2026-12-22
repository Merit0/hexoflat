import { describe, expect, it } from 'vitest';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { coordinateKey } from '../utils/hex-utils';
import { isEnterableTile } from './move-planner';
import { fixtureTokenId } from '../boards/token-ids-test-setup';
import { testBoard, putTestToken } from '../world/game-boards-test-setup';

function buildRevealedMap(width = 5, height = 5) {
  const map = testBoard({ id: 'move-planner', width, height });
  for (const tile of map.cells) tile.isRevealed = true;
  return map;
}

function placeAt(
  map: ReturnType<typeof buildRevealedMap>,
  coord: { columnIndex: number; rowIndex: number },
  key: string,
) {
  const tile = map.cells.find((t) => coordinateKey(t.coordinates) === coordinateKey(coord))!;
  putTestToken(map, tile, HexObjectFactory.create(fixtureTokenId(key, coord), key as never));
}

describe('isEnterableTile', () => {
  it('accepts a revealed, empty tile', () => {
    expect(isEnterableTile(buildRevealedMap(), { columnIndex: 1, rowIndex: 1 })).toBe(true);
  });

  it('rejects a tile the hero has not revealed yet', () => {
    const map = buildRevealedMap();
    const target = { columnIndex: 1, rowIndex: 1 };
    map.cells.find((t) => coordinateKey(t.coordinates) === coordinateKey(target))!.isRevealed =
      false;

    expect(isEnterableTile(map, target)).toBe(false);
  });

  it('rejects a tile occupied by something solid', () => {
    const map = buildRevealedMap();
    const target = { columnIndex: 1, rowIndex: 1 };
    placeAt(map, target, HEXOBJECT_KEYS.ROCK);

    expect(isEnterableTile(map, target)).toBe(false);
  });

  it('rejects the camp entrance, which is a transition rather than a destination', () => {
    const map = buildRevealedMap();
    const target = { columnIndex: 1, rowIndex: 1 };
    placeAt(map, target, HEXOBJECT_KEYS.CAMPING_ENTRANCE);

    expect(isEnterableTile(map, target)).toBe(false);
  });

  it('rejects a tile that is not on the map at all', () => {
    expect(isEnterableTile(buildRevealedMap(), { columnIndex: 99, rowIndex: 99 })).toBe(false);
  });
});
