import { inTestGame } from '../../world/game-boards-test-setup';
import { exploreBoard } from '../../world/exploration-test-setup';
import { beforeAll, describe, expect, it } from 'vitest';
import { contentKey } from '../content-keys';
import { EHexobjectGroup } from '../../abstraction/hexobject-abstraction';
import { drawnBoard } from '../../board-setup/drawn-board-test-setup';
import { EHexActionType } from '../../enums/hex-action-type';
import { resolveActions } from '../../game-resolvers/interactions-resolver';
import { cellIndexOf } from '../../boards/board-queries';
import { stepNeighbours, canEnter, HERO_STEP } from '../../world/cell-entry';
import { CAMP_BOOK_HEX } from '../../knowledge/camp-book';
import { HEXOBJECT_KEYS, type THexobjectKey } from '../../registry/hexobjects-registry';
import { coordinateKey, getHexNeighbors } from '../../utils/hex-utils';
import type { THeroToolKey } from '../equipment.content';
import { campObjectSpots, standsNextToCampObject } from './camp-object-spot';
import { CAMPING_BOARD } from './static/camping';
import { boardCellsWithTokens, tokenOn } from '../../world/token-commands';

const STALL = HEXOBJECT_KEYS.TRADER_STALL;
const GROUNDS = contentKey('training-grounds');
const HERO_TOOLS: THeroToolKey[] = [
  HEXOBJECT_KEYS.HAND,
  HEXOBJECT_KEYS.AXE,
  HEXOBJECT_KEYS.PICKAXE,
  HEXOBJECT_KEYS.RETURN_SCROLL,
  HEXOBJECT_KEYS.COINS,
  HEXOBJECT_KEYS.SWORD,
  HEXOBJECT_KEYS.SHIELD,
];

function camp() {
  const { map } = inTestGame(drawnBoard(CAMPING_BOARD));
  exploreBoard(map);
  return map;
}

function tileOf(key: THexobjectKey) {
  const map = camp();
  const tile = map.cells.find((candidate) => tokenOn(map, candidate)?.hexobjectKey === key);
  const hexobject = tile ? tokenOn(map, tile) : null;
  if (!tile || !hexobject) throw new Error(`the camp drawing has no ${key}`);
  return { map, tile, hexobject };
}

describe('camp drawing: trader stall and Training Grounds', () => {
  it.skip('puts the stall on r09 c10 and Training Grounds on r05 c10 @needs-tokens:drawn', () => {
    expect(campObjectSpots(STALL)).toEqual([{ columnIndex: 10, rowIndex: 9 }]);
    expect(campObjectSpots(GROUNDS)).toEqual([{ columnIndex: 10, rowIndex: 5 }]);
    expect(tileOf(STALL).tile.coordinates).toEqual({ columnIndex: 10, rowIndex: 9 });
    expect(tileOf(GROUNDS).tile.coordinates).toEqual({ columnIndex: 10, rowIndex: 5 });
  });

  it('keeps both inside the tree wall and off the Book of Will hex', () => {
    const map = camp();
    const existing = new Set(map.cells.map((tile) => coordinateKey(tile.coordinates)));
    for (const key of [STALL, GROUNDS]) {
      const [spot] = campObjectSpots(key);
      expect(coordinateKey(spot)).not.toBe(coordinateKey(CAMP_BOOK_HEX));
      for (const hex of getHexNeighbors(spot)) expect(existing.has(coordinateKey(hex))).toBe(true);
    }
  });

  it.skip('leaves every free camp hex reachable from the gate @needs-tokens:drawn', () => {
    const map = camp();
    const index = cellIndexOf(map);
    const free = map.cells.filter((tile) => canEnter(tile, HERO_STEP, boardCellsWithTokens(map)));
    const gate = tileOf(HEXOBJECT_KEYS.HOMELAND_GATE).tile.coordinates;
    const start = getHexNeighbors(gate).find((hex) =>
      canEnter(index.get(coordinateKey(hex)), HERO_STEP, boardCellsWithTokens(map)),
    );
    if (!start) throw new Error('nothing to stand on beside the gate');
    const seen = new Set([coordinateKey(start)]);
    const queue = [start];
    while (queue.length > 0) {
      const center = queue.shift()!;
      for (const next of stepNeighbours(index, center, boardCellsWithTokens(map))) {
        const key = coordinateKey(next.coordinates);
        if (seen.has(key)) continue;
        seen.add(key);
        queue.push(next.coordinates);
      }
    }
    const unreachable = free.filter((tile) => !seen.has(coordinateKey(tile.coordinates)));
    expect(unreachable.map((tile) => tile.coordinates)).toEqual([]);
  });

  it('lets the hero stand next to the stall on all six sides', () => {
    const [stall] = campObjectSpots(STALL);
    for (const hex of getHexNeighbors(stall)) {
      expect(standsNextToCampObject({ locationKey: 'camping', coordinates: hex }, STALL)).toBe(
        true,
      );
    }
    expect(standsNextToCampObject({ locationKey: 'camping', coordinates: stall }, STALL)).toBe(
      false,
    );
  });
});

describe.skip('trader stall @needs-tokens:drawn', () => {
  let { map, tile, hexobject } = {} as ReturnType<typeof tileOf>;
  beforeAll(() => {
    ({ map, tile, hexobject } = tileOf(STALL));
  });

  it('is solid @needs-tokens:drawn', () => {
    expect(canEnter(tile, HERO_STEP, boardCellsWithTokens(map))).toBe(false);
  });

  it('offers OPEN to the hand only, for free @needs-tokens:drawn', () => {
    expect(resolveActions(HEXOBJECT_KEYS.HAND, hexobject).map((a) => a.actioType)).toEqual([
      EHexActionType.OPEN,
    ]);
    for (const tool of HERO_TOOLS.filter((key) => key !== HEXOBJECT_KEYS.HAND)) {
      expect(resolveActions(tool, hexobject)).toEqual([]);
    }
    expect(CAMPING_BOARD.legend.S.hexobjectKey).toBe(STALL);
  });

  it('shows the shop sprite and is not locked @needs-tokens:drawn', () => {
    expect(hexobject.spritePath).toBe('/hex-assets/hex-constructs/camping/shop-hex.png');
    expect(
      hexobject.groupType === EHexobjectGroup.CONSTRUCTION && hexobject.construction.isLocked,
    ).toBe(false);
  });
});

describe.skip('Training Grounds @needs-tokens:drawn', () => {
  let { map, tile, hexobject } = {} as ReturnType<typeof tileOf>;
  beforeAll(() => {
    ({ map, tile, hexobject } = tileOf(GROUNDS));
  });

  it('is solid, interactable and not marked locked @needs-tokens:drawn', () => {
    expect(canEnter(tile, HERO_STEP, boardCellsWithTokens(map))).toBe(false);
    expect(hexobject.isInteractable).toBe(true);
    expect(
      hexobject.groupType === EHexobjectGroup.CONSTRUCTION && hexobject.construction.isLocked,
    ).toBe(false);
    expect(hexobject.spritePath).toBe(
      '/hex-assets/hex-constructs/camping/training-grounds-hex.png',
    );
  });

  it('offers ENTER to the hand only @needs-tokens:drawn', () => {
    expect(resolveActions(HEXOBJECT_KEYS.HAND, hexobject).map((a) => a.actioType)).toEqual([
      EHexActionType.ENTER,
    ]);
    for (const tool of HERO_TOOLS.filter((key) => key !== HEXOBJECT_KEYS.HAND)) {
      expect(resolveActions(tool, hexobject)).toEqual([]);
    }
  });
});
