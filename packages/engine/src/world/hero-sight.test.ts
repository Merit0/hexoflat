import { describe, expect, it } from 'vitest';
import { EQUIPMENT_ATTRIBUTES } from '../content/equipment-attributes.content';
import { EQUIPMENT_TYPES } from '../content/item-types.content';
import {
  fixtureGenerator,
  rollFor,
  typeOf,
} from '../tokens/equipment/generator/generator-test-setup';
import { resolveHeroStats } from '../tokens/equipment/hero-stats';
import { hexDistance } from '../utils/hex-utils';
import { testBoard } from './game-boards-test-setup';
import { cellsInSight, heroSightRadius } from './hero-sight';
import { fogInventory, NO_GEAR } from './hero-sight-test-setup';

describe('A01 hero sight', () => {
  it.each([
    { bonus: 0, count: 7 },
    { bonus: 1, count: 19 },
    { bonus: 2, count: 37 },
  ])('EA-12: bonus $bonus sees $count cells around either row parity', ({ bonus, count }) => {
    const map = testBoard({ id: 'sight', width: 11, height: 11 });
    const sight = bonus ? fogInventory(bonus) : NO_GEAR;
    for (const rowIndex of [4, 5]) {
      const at = { columnIndex: 5, rowIndex };
      const seen = cellsInSight(map, at, sight);
      expect(seen).toHaveLength(count);
      expect(seen.every((cell) => hexDistance(at, cell) <= 1 + bonus)).toBe(true);
    }
  });

  it('caps multiple equipped contributions at +2 and ignores the bag', () => {
    const inventory = fogInventory(2);
    inventory.equip.armor = { ...inventory.equip.helm!, id: 'other' };
    expect(heroSightRadius(inventory)).toBe(3);
    expect(heroSightRadius(fogInventory(2, false))).toBe(1);
  });

  it('sees only existing cells at an edge and beyond a void', () => {
    const dense = testBoard({ id: 'sparse-sight', width: 9, height: 9 });
    const map = testBoard({
      ...dense,
      cells: dense.cells.filter(({ coordinates }) => coordinates.columnIndex !== 1),
    });
    const seen = cellsInSight(map, { columnIndex: 0, rowIndex: 4 }, fogInventory(2));
    expect(seen.every(({ columnIndex }) => columnIndex !== 1)).toBe(true);
    expect(seen.some(({ columnIndex }) => columnIndex === 2)).toBe(true);
  });

  it('sees nothing from a place off the board', () => {
    const map = testBoard({ id: 'off-sight', width: 5, height: 5 });
    expect(cellsInSight(map, { columnIndex: 99, rowIndex: 99 }, NO_GEAR)).toEqual([]);
  });

  it('EA-16: fog is implemented, rolls for helms, and reaches its stat reader', () => {
    expect(EQUIPMENT_ATTRIBUTES.find(({ key }) => key === 'fog')?.implemented).toBe(true);
    const generator = fixtureGenerator(EQUIPMENT_ATTRIBUTES);
    const rolls = Array.from({ length: 100 }, (_, seed) =>
      rollFor(generator, typeOf('helm'), 4, seed).map(({ key }) => key),
    );
    expect(rolls.some((keys) => keys.includes('fog'))).toBe(true);
    expect(rolls.flat().every((key) => ['heart', 'will', 'fog'].includes(key))).toBe(true);
    const attributes = EQUIPMENT_ATTRIBUTES.map((attribute) =>
      attribute.key === 'fog' ? { ...attribute, deprecated: true } : attribute,
    );
    expect(
      resolveHeroStats(Object.values(fogInventory(1).equip), { attributes, types: EQUIPMENT_TYPES })
        .fogRadius,
    ).toBe(1);
  });
});
