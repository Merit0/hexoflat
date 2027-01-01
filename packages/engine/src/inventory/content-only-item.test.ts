import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DevConsumeItemCommandSchema, DevGrantItemCommandSchema } from '../aggregates';
import { AGGREGATES, readAggregate } from '../aggregates/registry';
import { runOf } from '../chests/chest-test-setup';
import { backKindFailures } from '../content/back-face-rules';
import { isItemKey } from '../content/collectible';
import { CONTENT } from '../content/content-map';
import type * as ContentMap from '../content/content-map';
import { validateContent } from '../content/validate-content';
import { HEXOBJECT_KEYS, type THexobjectKey } from '../registry/hexobjects-registry';
import { actionsOf, besideCell, take } from '../token-interaction/back-face-test-setup';
import { FREE, idsAt, played, put } from '../world/drawn-token-test-setup';
import type * as EnabledTokenKinds from '../world/enabled-token-kinds';
import type { ServerWorld } from '../world/server-world';
import { applyConsumeItem, applyGrantItem } from './apply-stock';
import { toAggregate } from './inventory-adapter';
import { bag, fresh, give, HERO, move, run, stash, world } from './inventory-command-test-setup';
import { ConsumeItemCommandSchema, GrantItemCommandSchema } from './inventory-commands';
import type { InventoryState } from './inventory-state';
import { canStackTogether } from './item-queries';

vi.mock('../content/content-map', async (importOriginal) => {
  const original = await importOriginal<typeof ContentMap>();
  const { diamond, 'hero-portal': scroll } = original.CONTENT;
  const ruby = { ...diamond, hexobjectKey: 'test-ruby' };
  const pearl = { ...scroll, hexobjectKey: 'test-pearl', title: diamond.title };
  return { ...original, CONTENT: { ...original.CONTENT, 'test-ruby': ruby, 'test-pearl': pearl } };
});
vi.mock('../world/enabled-token-kinds', async (importOriginal) => {
  const original = await importOriginal<typeof EnabledTokenKinds>();
  const kinds = new Set([...original.ENABLED_TOKEN_KINDS, 'test-ruby']);
  return { ...original, ENABLED_TOKEN_KINDS: kinds };
});

const RUBY = 'test-ruby' as THexobjectKey;
const PEARL = 'test-pearl' as THexobjectKey;
const [FIRST] = played(1);

const roomy = () => ({ ...fresh(), capacityKg: 100_000 });
const payloadOf = (state: InventoryState, key: THexobjectKey, amount: number) => ({
  heroId: HERO,
  revision: state.revision,
  key,
  amount,
});
const grant = (state: InventoryState, key: THexobjectKey, amount: number) =>
  applyGrantItem(state, {
    type: 'GRANT_ITEM',
    payload: { ...payloadOf(state, key, amount), source: 'dev' },
  });
const granted = (state: InventoryState, key: THexobjectKey, amount: number) => {
  const result = grant(state, key, amount);
  expect(result.events.map(({ type }) => type)).toEqual(['ITEM_GRANTED', 'INVENTORY_CHANGED']);
  return result.inventory!;
};
const cellsOf = (cells: InventoryState['bag']) =>
  cells.flatMap((cell) => (cell ? [[cell.key, cell.amount]] : []));
const load = (state: InventoryState) =>
  readAggregate(
    'inventory',
    AGGREGATES.inventory.schemaVersion,
    JSON.parse(JSON.stringify(state)) as unknown,
  );

it('REQ-TM-073 the fixture kinds have no entry in the registry of code names', () => {
  const names: readonly string[] = Object.values(HEXOBJECT_KEYS);

  expect([RUBY, PEARL].filter((key) => names.includes(key))).toEqual([]);
});

it('REQ-TM-071 REQ-TM-073 the content check and the item rule accept the fixture kinds', () => {
  expect(() => validateContent()).not.toThrow();
  expect([RUBY, PEARL].every(isItemKey)).toBe(true);
});

it('REQ-TM-088 a ruby is a good back of a boulder', () => {
  expect(backKindFailures(CONTENT.boulder, RUBY, CONTENT)).toEqual([]);
});

describe('REQ-TM-074 a content-only item on the board', () => {
  let board: ServerWorld;

  beforeEach(() => {
    board = besideCell(FREE, '3:4');
    put(board, FREE, RUBY);
  });

  it('REQ-TM-074 the hand takes the offered ruby into the bag', () => {
    expect(actionsOf(board, FIRST)).toEqual(['TAKE']);

    const outcome = take(runOf(board), FIRST);

    expect(outcome).toMatchObject({ ok: true });
    expect(cellsOf((outcome as { inventory: InventoryState }).inventory.bag)).toEqual([[RUBY, 1]]);
    expect(idsAt(board, FREE)).toEqual([]);
  });

  it('REQ-TM-078 a bag without room for the weight leaves the ruby on the board', () => {
    const inventory = { ...fresh(), capacityKg: 0.01 };

    expect(take(runOf(board, { inventory }), FIRST)).toMatchObject({
      ok: false,
      code: 'OVERWEIGHT',
    });
    expect(idsAt(board, FREE)).toEqual([FIRST]);
  });
});

describe('REQ-TM-075 a content-only item in the inventory', () => {
  it('REQ-TM-075 REQ-TM-076 two grants make one stack and a use takes from it', () => {
    const state = granted(granted(roomy(), RUBY, 3), RUBY, 4);
    expect(cellsOf(state.bag)).toEqual([[RUBY, 7]]);

    const used = applyConsumeItem(state, {
      type: 'CONSUME_ITEM',
      payload: payloadOf(state, RUBY, 2),
    });

    expect(used.ok).toBe(true);
    expect(cellsOf(used.inventory!.bag)).toEqual([[RUBY, 5]]);
  });

  it('REQ-TM-077 a ruby and a diamond never share a stack', () => {
    const state = granted(granted(granted(roomy(), 'diamond', 2), RUBY, 2), 'diamond', 1);
    const [diamond, ruby] = toAggregate(state).bag;

    expect(cellsOf(state.bag)).toEqual([
      ['diamond', 3],
      [RUBY, 2],
    ]);
    expect(canStackTogether(diamond!, ruby!)).toBe(false);
  });

  it('REQ-TM-078 the stack limit of the content kind starts a new cell', () => {
    expect(cellsOf(granted(roomy(), PEARL, 53).bag)).toEqual([
      [PEARL, 50],
      [PEARL, 3],
    ]);
  });

  it.each([
    ['TOO_HEAVY', () => ({ ...fresh(), capacityKg: 0.01 })],
    [
      'BAG_FULL',
      () => {
        const state = roomy();
        state.bag.forEach((_, index) => give(state, bag(index), 'stone'));
        return state;
      },
    ],
  ])('REQ-TM-078 %s refuses the grant and changes nothing', (reason, prepare) => {
    const state = prepare();
    const before = structuredClone(state);

    const result = grant(state, RUBY, 1);

    expect(result.ok).toBe(false);
    expect(result.events).toMatchObject([{ type: 'ITEM_GRANT_REJECTED', payload: { reason } }]);
    expect(result.inventory).toEqual(before);
  });

  it('REQ-TM-079 a saved ruby returns with the same cell', () => {
    const state = granted(roomy(), RUBY, 7);

    expect(load(state)).toEqual(state);
  });

  it('REQ-TM-080 a stack of rubies goes to the stash and returns whole', () => {
    const start = world(granted(roomy(), RUBY, 7));
    const ruby = start.inventory!.bag[0];

    const stored = run(start, move(1, bag(0), stash(0))).state;
    expect([stored.inventory!.bag[0], stored.inventory!.stash.cells[0]]).toEqual([null, ruby]);
    const returned = run(stored, move(2, stash(0), bag(0))).state;

    expect([returned.inventory!.bag[0], returned.inventory!.stash.cells[0]]).toEqual([ruby, null]);
  });

  it.each([
    ['GRANT_ITEM', GrantItemCommandSchema],
    ['CONSUME_ITEM', ConsumeItemCommandSchema],
    ['DEV_GRANT_ITEM', DevGrantItemCommandSchema],
    ['DEV_CONSUME_ITEM', DevConsumeItemCommandSchema],
  ])('REQ-TM-075 %s accepts a ruby', (type, schema) => {
    const payload = { ...payloadOf(fresh(), RUBY, 1), source: 'dev' };

    expect(schema.safeParse({ type, payload }).success).toBe(true);
  });
});
