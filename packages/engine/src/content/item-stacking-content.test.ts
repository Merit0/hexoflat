import { describe, expect, it } from 'vitest';
import { EHexobjectGroup, type ILootTraits } from '../abstraction/hexobject-abstraction';
import type { THexobjectKey } from '../registry/hexobjects-registry';
import { resolveInventoryView } from '../utils/inventory/traits-resolver';
import { CONTENT } from './content-map';
import { ContentDefinitionSchema, type TContentEntry } from './content-schema';
import { EQUIPMENT_CONTENT } from './equipment.content';
import { LOOT_CONTENT } from './loot.content';
import { TOOL_CONTENT } from './tools.content';
import { validateContent } from './validate-content';
import { tokenTypeFailures } from './validate-token-types';

const portal = LOOT_CONTENT['hero-portal'];
const { axe } = TOOL_CONTENT;
const { sword } = EQUIPMENT_CONTENT;

const withLoot = (loot: object) => ({ ...portal, loot: { ...portal.loot, ...loot } });
const withTraits = (traits: object) => withLoot({ traits: { ...portal.loot.traits, ...traits } });
const failuresAt = (entry: unknown) =>
  ContentDefinitionSchema.safeParse(entry).error?.issues.map(({ path }) => path.join('.')) ?? [];

function stackingRuleOf(key: THexobjectKey, traits: ILootTraits) {
  const { defaultAmount, stackKey } = resolveInventoryView(key);
  return [key, defaultAmount, { ...traits, stackKey }];
}

const BAD_COUNTS = [0, -1, -5];
const FRACTIONS = [0.5, 1.5, Number.NaN, Number.POSITIVE_INFINITY];

describe('REQ-TM-001 a definition names its own kind as the stack key', () => {
  it('REQ-TM-001 the key of another kind is refused', () => {
    expect(failuresAt(withTraits({ stackKey: 'stone' }))).toEqual(['loot.traits.stackKey']);
    expect(failuresAt(withTraits({ stackKey: 'hero-portal' }))).toEqual([]);
  });

  it('REQ-TM-001 the start of the engine reports the wrong definition', () => {
    const wrong = withTraits({ stackKey: 'stone' }) as TContentEntry;
    const failures = tokenTypeFailures({ ...CONTENT, 'hero-portal': wrong });

    expect(failures.map(({ code, key }) => [code, key])).toEqual([['TOKEN_SCHEMA', 'hero-portal']]);
  });
});

describe('the limits and the quantities of a definition', () => {
  it.each(BAD_COUNTS)('REQ-TM-010 the maximum stack %s is refused', (maxStack) => {
    expect(failuresAt(withTraits({ maxStack }))).toEqual(['loot.traits.maxStack']);
  });

  it.each(FRACTIONS)('REQ-TM-011 the maximum stack %s is refused', (maxStack) => {
    expect(failuresAt(withTraits({ maxStack }))).toEqual(['loot.traits.maxStack']);
  });

  it.each([...BAD_COUNTS, ...FRACTIONS])('REQ-TM-012 the loot quantity %s is refused', (amount) => {
    expect(failuresAt(withLoot({ amount }))).toEqual(['loot.amount']);
  });

  it('REQ-TM-013 a negative weight is refused for each item group, zero is accepted', () => {
    const weigh = (weightKG: number) => [
      withTraits({ weightKG }),
      { ...axe, tool: { ...axe.tool, traits: { weightKG } } },
      { ...sword, equipment: { ...sword.equipment, traits: { weightKG } } },
    ];

    expect(weigh(-0.1).map(failuresAt)).toEqual([
      ['loot.traits.weightKG'],
      ['tool.traits.weightKG'],
      ['equipment.traits.weightKG'],
    ]);
    expect(weigh(0).map(failuresAt)).toEqual([[], [], []]);
  });

  it.each([false, undefined])(
    'REQ-TM-009 a kind with stackable %s declares no maximum stack',
    (stackable) => {
      expect(failuresAt(withTraits({ stackable, maxStack: 50 }))).toEqual(['loot.traits.maxStack']);
      expect(failuresAt(withTraits({ stackable, maxStack: undefined }))).toEqual([]);
    },
  );

  it('REQ-TM-008 a stackable kind without a maximum and a quantity is accepted', () => {
    expect(failuresAt(withTraits({ stackable: true, maxStack: undefined }))).toEqual([]);
    expect(failuresAt(withLoot({ amount: undefined }))).toEqual([]);
    expect(failuresAt(CONTENT.stone)).toEqual([]);
  });
});

describe('the shipped content', () => {
  it('REQ-TM-014 passes the validation', () => {
    expect(tokenTypeFailures()).toEqual([]);
    expect(() => validateContent()).not.toThrow();
  });

  it('REQ-TM-018 keeps the stacking rule of each loot kind, enabled or not', () => {
    const rules = Object.values(CONTENT).flatMap((entry) =>
      entry.groupType === EHexobjectGroup.LOOT
        ? [stackingRuleOf(entry.hexobjectKey, entry.loot.traits)]
        : [],
    );

    expect(rules).toHaveLength(9);
    expect(rules).toEqual(
      expect.arrayContaining([
        ['delve-key', 1, { stackable: false, stackKey: 'delve-key', weightKG: 0 }],
        ['coins', 1, { stackable: true, stackKey: 'coins', weightKG: 0.001 }],
        [
          'health-bottle',
          1,
          { stackable: true, stackKey: 'health-bottle', maxStack: 10, weightKG: 0.1 },
        ],
        [
          'energy-bottle',
          10,
          { stackable: true, stackKey: 'energy-bottle', maxStack: 10, weightKG: 0.1 },
        ],
        [
          'mana-bottle',
          10,
          { stackable: true, stackKey: 'mana-bottle', maxStack: 10, weightKG: 0.1 },
        ],
        [
          'hero-portal',
          1,
          { stackable: true, stackKey: 'hero-portal', maxStack: 50, weightKG: 0.05 },
        ],
        ['wooden-log', 1, { stackable: true, stackKey: 'wooden-log', weightKG: 1 }],
        ['stone', 1, { stackable: true, stackKey: 'stone', weightKG: 1 }],
        ['diamond', 1, { stackable: true, stackKey: 'diamond', weightKG: 0.1 }],
      ]),
    );
  });
});
