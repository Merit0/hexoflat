import { describe, expect, it } from 'vitest';
import { readAggregate, AGGREGATES } from '../aggregates/registry';
import { HexObjectFactory } from '../factory/hex-object-factory';
import type { THexobjectKey } from '../registry/hexobjects-registry';
import { sampleToken } from '../tokens/token-test-setup';
import { parseCoordinateKey } from '../utils/hex-utils';
import { mergeItemStacks } from '../utils/inventory/traits-resolver';
import { croupierOf } from '../world/game-boards';
import { testBoard, testGame } from '../world/game-boards-test-setup';
import { applyConsumeItem, applyGrantItem } from './apply-stock';
import { toAggregate } from './inventory-adapter';
import { bag, fresh, give, HERO, move, run, stash, world } from './inventory-command-test-setup';
import { inventoryItemSchema, type InventoryState } from './inventory-state';
import { canStackTogether } from './item-queries';
import { countItem } from './plan-stock';

const roomy = () => ({ ...fresh(), capacityKg: 100_000 });

const grant = (state: InventoryState, key: THexobjectKey, amount: number) =>
  applyGrantItem(state, {
    type: 'GRANT_ITEM',
    payload: { heroId: HERO, revision: state.revision, key, amount, source: 'dev' },
  });

const consume = (state: InventoryState, key: THexobjectKey, amount: number) =>
  applyConsumeItem(state, {
    type: 'CONSUME_ITEM',
    payload: { heroId: HERO, revision: state.revision, key, amount },
  });

function granted(state: InventoryState, key: THexobjectKey, amount: number): InventoryState {
  const result = grant(state, key, amount);
  expect(result.ok).toBe(true);
  return result.inventory!;
}

const held = (state: InventoryState, key: THexobjectKey) => countItem(toAggregate(state), key);
const cellsOf = (state: InventoryState) =>
  state.bag.flatMap((cell) => (cell ? [[cell.key, cell.amount]] : []));
const load = (state: unknown) =>
  readAggregate(
    'inventory',
    AGGREGATES.inventory.schemaVersion,
    JSON.parse(JSON.stringify(state)) as unknown,
  );

function withForeignStackKey(where: ReturnType<typeof bag> | ReturnType<typeof stash> = bag(0)) {
  const state = roomy();
  give(state, where, 'diamond').stackKey = 'stone';
  return state;
}

describe('REQ-TM-003 the stack key of another kind', () => {
  it('REQ-TM-003 three granted stones leave one diamond and become three stones', () => {
    const state = granted(withForeignStackKey(), 'stone', 3);

    expect(held(state, 'diamond')).toBe(1);
    expect(held(state, 'stone')).toBe(3);
    expect(cellsOf(state)).toEqual([
      ['diamond', 1],
      ['stone', 3],
    ]);
  });

  it('REQ-TM-003 the cell of the audit is no valid inventory item', () => {
    const cell = { id: 'hero-1:0', key: 'diamond', type: 'loot', amount: 1 };

    expect(inventoryItemSchema.safeParse({ ...cell, stackKey: 'stone' }).success).toBe(false);
    expect(inventoryItemSchema.safeParse({ ...cell, stackKey: 'diamond' }).success).toBe(true);
    expect(inventoryItemSchema.safeParse(cell).success).toBe(true);
  });
});

describe('REQ-TM-002 a wrong identity gives nothing to another kind', () => {
  it.each([
    [0, 1],
    [1, 0],
  ])('REQ-TM-002 a move from cell %i to cell %i swaps the two kinds', (from, to) => {
    const state = withForeignStackKey();
    give(state, bag(1), 'stone', 3);

    const { inventory } = run(world(state), move(0, bag(from), bag(to))).state;

    expect(cellsOf(inventory!)).toEqual([
      ['stone', 3],
      ['diamond', 1],
    ]);
  });

  it('REQ-TM-002 the sorted stash keeps both kinds apart', () => {
    const state = withForeignStackKey(stash(0));
    give(state, stash(1), 'stone', 3);

    const { inventory } = run(world(state), {
      type: 'SORT_STASH',
      payload: { heroId: HERO, revision: 0 },
    }).state;

    const cells = inventory!.stash.cells.flatMap((cell) => (cell ? [[cell.key, cell.amount]] : []));
    expect(cells).toHaveLength(2);
    expect(cells).toEqual(
      expect.arrayContaining([
        ['diamond', 1],
        ['stone', 3],
      ]),
    );
  });

  it('REQ-TM-002 two kinds of one dimension never merge', () => {
    const { bag: cells } = toAggregate(granted(withForeignStackKey(), 'stone', 3));
    const [diamond, stone] = [cells[0]!, cells[1]!];

    expect(canStackTogether(diamond, stone)).toBe(false);
    expect(canStackTogether(stone, diamond)).toBe(false);
    expect(mergeItemStacks(diamond, stone)).toBe(false);
    expect([diamond.amount, stone.amount]).toEqual([1, 3]);
  });

  it('REQ-TM-002 a saved document with a wrong identity is refused and not repaired', () => {
    expect(() => load(withForeignStackKey())).toThrow(
      expect.objectContaining({ code: 'SAVE_DOCUMENT_INVALID' }),
    );
    expect(() => load(withForeignStackKey(stash(0)))).toThrow(
      expect.objectContaining({ code: 'SAVE_DOCUMENT_INVALID' }),
    );
  });
});

describe('the same kind stacks as before', () => {
  it.each([
    ['REQ-TM-004', 'stone'],
    ['REQ-TM-005', 'diamond'],
    ['REQ-TM-006', 'wooden-log'],
  ] as const)('%s %s keeps one stack with the exact quantity', (_id, key) => {
    const state = granted(granted(roomy(), key, 2), key, 3);

    expect(cellsOf(state)).toEqual([[key, 5]]);
    expect(cellsOf(consume(state, key, 4).inventory!)).toEqual([[key, 1]]);
  });

  it('REQ-TM-007 a stack of scrolls holds 50 and a spent scroll leaves the first stack', () => {
    const state = granted(granted(roomy(), 'hero-portal', 48), 'hero-portal', 5);

    expect(cellsOf(state)).toEqual([
      ['hero-portal', 50],
      ['hero-portal', 3],
    ]);
    expect(cellsOf(consume(state, 'hero-portal', 1).inventory!)).toEqual([
      ['hero-portal', 49],
      ['hero-portal', 3],
    ]);
  });

  it('REQ-TM-008 a stack of coins has no maximum', () => {
    const state = granted(granted(roomy(), 'coins', 9_999), 'coins', 1_000_000);

    expect(cellsOf(state)).toEqual([['coins', 1_009_999]]);
  });

  it('REQ-TM-009 a kind without stacks and a unique item keep one cell for each piece', () => {
    expect(cellsOf(granted(granted(roomy(), 'delve-key', 1), 'delve-key', 2))).toEqual([
      ['delve-key', 1],
      ['delve-key', 1],
      ['delve-key', 1],
    ]);
    const state = roomy();
    give(state, bag(0), 'sword').token = sampleToken({ id: 'one' });
    give(state, bag(1), 'sword').token = sampleToken({ id: 'two' });
    const [one, two] = toAggregate(state).bag;
    expect(canStackTogether(one!, two!)).toBe(false);
  });

  it('REQ-TM-004 a cell without a stack key still takes no other piece', () => {
    const state = roomy();
    delete give(state, bag(0), 'stone', 2).stackKey;

    expect(cellsOf(granted(load(state), 'stone', 3))).toEqual([
      ['stone', 2],
      ['stone', 3],
    ]);
  });
});

describe('the documents and the refusals', () => {
  it('REQ-TM-015 a saved inventory returns with the same kinds and quantities', () => {
    const state = (['stone', 'diamond', 'wooden-log', 'hero-portal', 'coins'] as const).reduce(
      (before, key, index) => granted(before, key, index + 1),
      roomy(),
    );
    give(state, bag(10), 'sword').token = sampleToken();
    give(state, stash(3), 'stone', 7);

    expect(load(state)).toEqual(state);
    expect(cellsOf(granted(load(state), 'stone', 4))[0]).toEqual(['stone', 5]);
  });

  it('REQ-TM-016 a refused grant, use or move changes no cell', () => {
    const state = withForeignStackKey();
    state.capacityKg = 1;
    give(state, bag(1), 'hero-portal', 50);
    give(state, bag(2), 'hero-portal', 2);
    const before = structuredClone(state);

    expect(grant(state, 'stone', 3)).toMatchObject({ ok: false, inventory: before });
    expect(consume(state, 'stone', 1)).toMatchObject({ ok: false, inventory: before });
    expect(run(world(state), move(0, bag(2), bag(1))).state.inventory).toEqual(before);
    expect(state).toEqual(before);
  });
});

describe('REQ-TM-017 the stack of a board cell is no inventory stack', () => {
  it('REQ-TM-017 a cell holds five boulders but one stone', () => {
    const map = testBoard({ width: 4, height: 4 }, testGame());
    const place = (at: string, key: THexobjectKey, count: number) =>
      Array.from({ length: count }, (_, index) =>
        croupierOf(map).placeToken(
          map,
          parseCoordinateKey(at),
          HexObjectFactory.create(`${key}-${index}`, key),
        ),
      ).map(({ kind }) => kind);

    expect(place('1:1', 'boulder', 6)).toEqual([...Array<string>(5).fill('PLACED'), 'REFUSED']);
    expect(place('2:2', 'stone', 2)).toEqual(['PLACED', 'REFUSED']);
  });
});
