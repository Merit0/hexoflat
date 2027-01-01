import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EHexCollision, EHexobjectGroup } from '../abstraction/hexobject-abstraction';
import { CONTENT } from '../content/content-map';
import { contentKey } from '../content/content-keys';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { HEXOBJECT_KEYS, type THexobjectKey } from '../registry/hexobjects-registry';
import { actorMayStandOn } from './actor-stand';
import type { BoardCell } from '../boards/board-queries';
import { canEnter, HERO_ARRIVAL, HERO_STEP } from './cell-entry';
import { tokenCellsOf } from './token-cells';
import { standOverride } from './stand-override';

vi.mock('./stand-override', () => ({ standOverride: vi.fn(() => null) }));

const AT = { columnIndex: 2, rowIndex: 2 };
const LOOT = HEXOBJECT_KEYS.DELVE_KEY;
const TOOL = HEXOBJECT_KEYS.HAND;
const SAW = contentKey('saw');
const GRAVE = HEXOBJECT_KEYS.GRAVE;
const SOLID = HEXOBJECT_KEYS.BOULDER;

const holding = (key: THexobjectKey) => HexObjectFactory.create(`b:2:2:${key}`, key);

const CELL: BoardCell = { coordinates: AT, cellType: 'ground' };

const board = (...keys: THexobjectKey[]) => ({
  ...tokenCellsOf([CELL], () => keys.map(holding)),
  isExplored: () => true,
});

const override = vi.mocked(standOverride);

beforeEach(() => {
  override.mockReset();
  override.mockImplementation(() => null);
});

describe('REQ-STAND-01 whether an actor may stand on a token comes from its type', () => {
  it('REQ-STAND-01 loot blocks the hero although its collision is NONE', () => {
    expect(holding(LOOT).collision).toBe(EHexCollision.NONE);
    expect(actorMayStandOn(holding(LOOT), 'PLAYER')).toBe(false);
    expect(canEnter(CELL, HERO_STEP, board(LOOT))).toBe(false);
    expect(canEnter(CELL, HERO_ARRIVAL, board(LOOT))).toBe(false);
  });

  it('REQ-STAND-01 no loot type lets the hero stand; only loot declares `actorStands: false`', () => {
    const entries = Object.values(CONTENT);
    const loot = entries.filter((entry) => entry.groupType === EHexobjectGroup.LOOT);
    const standable = loot.filter(({ hexobjectKey }) =>
      actorMayStandOn(holding(hexobjectKey), 'PLAYER'),
    );

    expect(loot).toHaveLength(9);
    expect(standable).toEqual([]);
    expect(
      entries.filter(
        ({ actorStands, groupType }) => actorStands === false && groupType !== EHexobjectGroup.LOOT,
      ),
    ).toEqual([]);
  });

  it.each([TOOL, SAW, GRAVE])('REQ-STAND-01 %s lets the hero stand as today', (key) => {
    expect(actorMayStandOn(holding(key), 'PLAYER')).toBe(true);
    expect(canEnter(CELL, HERO_STEP, board(key))).toBe(true);
  });

  it('REQ-STAND-01 a SOLID token blocks', () => {
    expect(actorMayStandOn(holding(SOLID), 'PLAYER')).toBe(false);
    expect(canEnter(CELL, HERO_ARRIVAL, board(SOLID))).toBe(false);
  });

  it('REQ-STAND-01 the rule reads every token of the stack', () => {
    expect(canEnter(CELL, HERO_STEP, board(LOOT, TOOL))).toBe(false);
    expect(canEnter(CELL, HERO_STEP, board(TOOL, TOOL))).toBe(true);
  });

  it('REQ-STAND-01 an empty cell lets the hero stand and asks no override', () => {
    expect(canEnter(CELL, HERO_STEP, board())).toBe(true);
    expect(override).not.toHaveBeenCalled();
  });

  it.each([
    [LOOT, true],
    [SOLID, true],
    [TOOL, false],
    [SAW, false],
    [GRAVE, false],
  ] as const)('REQ-STAND-01 the override flips %s to %s', (key, flipped) => {
    const before = actorMayStandOn(holding(key), 'PLAYER');
    override.mockImplementation(() => flipped);
    expect(before).toBe(!flipped);
    expect(actorMayStandOn(holding(key), 'PLAYER')).toBe(flipped);
    expect(canEnter(CELL, HERO_STEP, board(key))).toBe(flipped);
    expect(override).toHaveBeenCalledWith(holding(key), 'PLAYER');
  });
});
