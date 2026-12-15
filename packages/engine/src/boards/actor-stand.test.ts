import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EHexCollision, EHexobjectGroup } from '../abstraction/hexobject-abstraction';
import { CONTENT } from '../content/content-map';
import { contentKey } from '../content/content-keys';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { HEXOBJECT_KEYS, type THexobjectKey } from '../registry/hexobjects-registry';
import { canActorStand } from './actor-stand';
import { canEnter, HERO_ARRIVAL, HERO_STEP, type BoardCell } from './board-queries';
import { standOverride } from './stand-override';

vi.mock('./stand-override', () => ({ standOverride: vi.fn(() => null) }));

const AT = { columnIndex: 2, rowIndex: 2 };
const LOOT = HEXOBJECT_KEYS.DELVE_KEY;
const TOOL = HEXOBJECT_KEYS.HAND;
const SAW = contentKey('saw');
const GRAVE = HEXOBJECT_KEYS.GRAVE;
const SOLID = HEXOBJECT_KEYS.ROCK;

const holding = (key: THexobjectKey) => HexObjectFactory.create(`b:2:2:${key}`, key);

function cell(key: THexobjectKey | null, layer: 'hexobject' | 'hiddenObject' = 'hexobject') {
  const base: BoardCell = { coordinates: AT, isRevealed: true, hexobject: null, terrain: 'ground' };
  return key ? { ...base, [layer]: holding(key) } : base;
}

const override = vi.mocked(standOverride);

beforeEach(() => {
  override.mockReset();
  override.mockImplementation(() => null);
});

describe('REQ-STAND-01 whether an actor may stand on a token comes from its type', () => {
  it('REQ-STAND-01 loot blocks the hero although its collision is NONE', () => {
    expect(holding(LOOT).collision).toBe(EHexCollision.NONE);
    expect(canActorStand(cell(LOOT), 'PLAYER')).toBe(false);
    expect(canEnter(cell(LOOT), HERO_STEP)).toBe(false);
    expect(canEnter(cell(LOOT), HERO_ARRIVAL)).toBe(false);
  });

  it('REQ-STAND-01 every loot type says no in content; no other type does', () => {
    const refusing = Object.values(CONTENT)
      .filter((entry) => entry.actorStands === false)
      .map((entry) => entry.groupType);
    const loot = Object.values(CONTENT).filter((entry) => entry.groupType === EHexobjectGroup.LOOT);
    expect(refusing.length).toBe(loot.length);
    expect(new Set(refusing)).toEqual(new Set([EHexobjectGroup.LOOT]));
  });

  it.each([TOOL, SAW, GRAVE])('REQ-STAND-01 %s lets the hero stand as today', (key) => {
    expect(canActorStand(cell(key), 'PLAYER')).toBe(true);
    expect(canEnter(cell(key), HERO_STEP)).toBe(true);
  });

  it('REQ-STAND-01 a SOLID token blocks', () => {
    expect(canActorStand(cell(SOLID), 'PLAYER')).toBe(false);
    expect(canEnter(cell(SOLID), HERO_ARRIVAL)).toBe(false);
  });

  it('REQ-STAND-01 the rule reads the covered token too', () => {
    expect(canActorStand(cell(LOOT, 'hiddenObject'), 'PLAYER')).toBe(false);
    expect(canActorStand(cell(TOOL, 'hiddenObject'), 'PLAYER')).toBe(true);
  });

  it('REQ-STAND-01 an empty cell lets the hero stand and asks no override', () => {
    expect(canActorStand(cell(null), 'PLAYER')).toBe(true);
    expect(override).not.toHaveBeenCalled();
  });

  it.each([
    [LOOT, true],
    [SOLID, true],
    [TOOL, false],
    [SAW, false],
    [GRAVE, false],
  ] as const)('REQ-STAND-01 the override flips %s to %s', (key, flipped) => {
    const before = canActorStand(cell(key), 'PLAYER');
    override.mockImplementation(() => flipped);
    expect(before).toBe(!flipped);
    expect(canActorStand(cell(key), 'PLAYER')).toBe(flipped);
    expect(canEnter(cell(key), HERO_STEP)).toBe(flipped);
    expect(override).toHaveBeenCalledWith(holding(key), 'PLAYER');
  });
});
