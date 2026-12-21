import { beforeAll, describe, expect, it } from 'vitest';
import { buildStaticBoard } from '../../boards/build-static-board';
import { HEXOBJECT_KEYS } from '../../registry/hexobjects-registry';
import { coordinateKey, getHexNeighbors, hexDistance } from '../../utils/hex-utils';
import { campObjectSpots, standsNextToCampObject } from './camp-object-spot';
import { CAMPING_BOARD } from './static/camping';
import { testGame } from '../../world/game-boards-test-setup';
import { tokenOn } from '../../world/token-commands';

const CHEST = HEXOBJECT_KEYS.STASH_CHEST;

function chestOnTheBuiltCamp() {
  const { map } = buildStaticBoard(CAMPING_BOARD, undefined, testGame());
  const tile = map.tiles.find((candidate) => tokenOn(map, candidate)?.hexobjectKey === CHEST);
  if (!tile) throw new Error('the camp drawing has no stash chest');
  return tile.coordinates;
}

const inCamp = (coordinates: { columnIndex: number; rowIndex: number }) => ({
  locationKey: 'camping',
  coordinates,
});

describe('campObjectSpots', () => {
  it.skip('finds the stash chest exactly where the built camp map has it @needs-tokens:drawn', () => {
    expect(campObjectSpots(CHEST)).toEqual([chestOnTheBuiltCamp()]);
  });

  it('finds nothing for an object the camp drawing does not hold', () => {
    expect(campObjectSpots(HEXOBJECT_KEYS.SWORD)).toEqual([]);
  });
});

describe.skip('standsNextToCampObject', () => {
  let chest = {} as ReturnType<typeof chestOnTheBuiltCamp>;
  beforeAll(() => {
    chest = chestOnTheBuiltCamp();
  });

  it('is true on every one of the six hexes around the chest @needs-tokens:drawn', () => {
    const around = getHexNeighbors(chest);
    expect(around).toHaveLength(6);
    for (const hex of around) expect(standsNextToCampObject(inCamp(hex), CHEST)).toBe(true);
  });

  it('is false two hexes away from the chest @needs-tokens:drawn', () => {
    const { map } = buildStaticBoard(CAMPING_BOARD, undefined, testGame());
    const twoAway = map.tiles
      .map((tile) => tile.coordinates)
      .filter((hex) => hexDistance(hex, chest) === 2);
    expect(twoAway.length).toBeGreaterThan(0);
    for (const hex of twoAway) expect(standsNextToCampObject(inCamp(hex), CHEST)).toBe(false);
  });

  it('is false on the chest hex itself @needs-tokens:drawn', () => {
    expect(standsNextToCampObject(inCamp(chest), CHEST)).toBe(false);
  });

  it('is false next to the same hex in another location @needs-tokens:drawn', () => {
    const beside = getHexNeighbors(chest)[0];
    expect(standsNextToCampObject({ locationKey: 'silesia', coordinates: beside }, CHEST)).toBe(
      false,
    );
    expect(standsNextToCampObject({ locationKey: 'cave', coordinates: beside }, CHEST)).toBe(false);
  });

  it('is false when the server does not know where the hero is @needs-tokens:drawn', () => {
    expect(standsNextToCampObject(null, CHEST)).toBe(false);
  });

  it('answers for any drawn camp object, not only the chest @needs-tokens:drawn', () => {
    const [fire] = campObjectSpots(HEXOBJECT_KEYS.FIREPLACE);
    const beside = getHexNeighbors(fire).find(
      (hex) => coordinateKey(hex) !== coordinateKey(chest),
    )!;
    expect(standsNextToCampObject(inCamp(beside), HEXOBJECT_KEYS.FIREPLACE)).toBe(true);
    expect(standsNextToCampObject(inCamp(beside), HEXOBJECT_KEYS.SWORD)).toBe(false);
  });
});
