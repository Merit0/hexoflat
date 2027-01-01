import { describe, expect, it } from 'vitest';
import { DevConsumeItemCommandSchema, DevGrantItemCommandSchema } from '../aggregates';
import { AGGREGATES, readAggregate } from '../aggregates/registry';
import { contentKey } from '../content/content-keys';
import { getPrototype } from '../content/content-accessors';
import type { THexobjectKey } from '../registry/hexobjects-registry';
import { applyGrantItem } from './apply-stock';
import { toAggregate } from './inventory-adapter';
import { bag, fresh, give, HERO } from './inventory-command-test-setup';
import { ConsumeItemCommandSchema, GrantItemCommandSchema } from './inventory-commands';
import { planConsume } from './plan-stock';

const NON_ITEMS = [
  'hero',
  'tree',
  'boulder',
  'camping-entrance',
  'cave-entrance',
  'cave-exit',
  'hero-portal-endpoint',
  'stash-chest',
];
const UNKNOWN = ['ghost', 'toString', '__proto__', ''];
const REFUSED = [...NON_ITEMS, ...UNKNOWN];
const ITEMS = [
  'wooden-log',
  'stone',
  'diamond',
  'hero-portal',
  'coins',
  'axe',
  'pickaxe',
  'sword',
  'shield',
];
const SCHEMAS = [
  ['GRANT_ITEM', GrantItemCommandSchema],
  ['CONSUME_ITEM', ConsumeItemCommandSchema],
  ['DEV_GRANT_ITEM', DevGrantItemCommandSchema],
  ['DEV_CONSUME_ITEM', DevConsumeItemCommandSchema],
] as const;

const payloadOf = (key: string) => ({ heroId: HERO, revision: 0, key, amount: 1, source: 'dev' });
const savedWith = (key: string, type: string, where: 'bag' | 'stash') => {
  const state = fresh();
  const cell = { id: `${HERO}:0`, key, type, amount: 1 };
  const bagCells = where === 'bag' ? [cell, ...state.bag.slice(1)] : state.bag;
  const stashCells = where === 'stash' ? [cell, ...state.stash.cells.slice(1)] : state.stash.cells;
  return { ...state, idSeq: 1, bag: bagCells, stash: { ...state.stash, cells: stashCells } };
};
const load = (document: object) =>
  readAggregate('inventory', AGGREGATES.inventory.schemaVersion, document);
const invalid = expect.objectContaining({ code: 'SAVE_DOCUMENT_INVALID' }) as Error;

describe.each(SCHEMAS)('REQ-TM-082 the command %s', (type, schema) => {
  const accepts = (key: string) => schema.safeParse({ type, payload: payloadOf(key) }).success;

  it('REQ-TM-081 REQ-TM-082 refuses each non-item and each unknown key', () => {
    expect(REFUSED.filter(accepts)).toEqual([]);
  });

  it('REQ-TM-084 REQ-TM-085 accepts each item and refuses the hand', () => {
    expect([...ITEMS, 'hand'].filter(accepts)).toEqual(ITEMS);
  });
});

describe('REQ-TM-082 the grant rule', () => {
  it.each(REFUSED)('REQ-TM-081 REQ-TM-082 "%s" is refused and no cell changes', (key) => {
    const state = { ...fresh(), capacityKg: 100_000 };
    give(state, bag(0), 'stone', 3);
    const before = structuredClone(state);

    const result = applyGrantItem(state, {
      type: 'GRANT_ITEM',
      payload: { ...payloadOf(key), source: 'dev' },
    });

    expect(result).toEqual({
      ok: false,
      inventory: before,
      events: [
        { type: 'ITEM_GRANT_REJECTED', payload: { heroId: HERO, key, reason: 'UNKNOWN_ITEM' } },
      ],
    });
    expect(state).toEqual(before);
  });

  it.each(REFUSED)('REQ-TM-081 REQ-TM-082 "%s" cannot be consumed', (key) => {
    expect(planConsume(toAggregate(fresh()), key as THexobjectKey, 1)).toEqual({
      ok: false,
      reason: 'UNKNOWN_ITEM',
    });
  });
});

describe('REQ-TM-083 a saved inventory', () => {
  it.each(NON_ITEMS)('REQ-TM-083 a cell with "%s" is a damaged save', (key) => {
    const { groupType } = getPrototype(contentKey(key));

    expect(() => load(savedWith(key, groupType, 'bag'))).toThrow(invalid);
    expect(() => load(savedWith(key, groupType, 'stash'))).toThrow(invalid);
  });

  it.each(UNKNOWN)('REQ-TM-081 a cell with the unknown key "%s" is a damaged save', (key) => {
    expect(() => load(savedWith(key, 'loot', 'bag'))).toThrow(invalid);
  });

  it.each(ITEMS)('REQ-TM-085 REQ-TM-094 a cell with "%s" loads unchanged', (key) => {
    const document = savedWith(key, getPrototype(contentKey(key)).groupType, 'bag');

    expect(load(document)).toEqual(document);
  });
});
