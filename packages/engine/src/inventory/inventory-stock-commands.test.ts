import { campDropContext } from '../registry/location-drop-context';
import { describe, expect, it } from 'vitest';
import { applyCommand, type HexEngineState } from '../commands/apply-command';
import type { HexEngineCommand } from '../commands/hex-engine-commands';
import { createContext } from '../commands/command-test-context';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { toAggregate } from './inventory-adapter';
import { emptyInventoryState, mintItem, type InventoryState } from './inventory-state';
import { countItem } from './plan-stock';
import { testBoard } from '../world/game-boards-test-setup';

const HERO = 'h1';
const POTION = HEXOBJECT_KEYS.HEALTH_BOTTLE;

function world(inventory?: InventoryState): HexEngineState {
  const map = testBoard({ id: 'stock', width: 2, height: 2 });
  return {
    map,
    heroes: {},
    tokenSource: {
      seed: 'server-stock-secret',
      sourceId: 'stock-test',
      dropContext: campDropContext(),
    },
    inventory,
  };
}

function run(state: HexEngineState, command: HexEngineCommand) {
  return applyCommand(state, command, createContext());
}

const grant = (revision: number, amount = 1, key: string = POTION): HexEngineCommand => ({
  type: 'GRANT_ITEM',
  payload: { heroId: HERO, revision, key, amount, source: 'dev' },
});
const consume = (revision: number, amount = 1): HexEngineCommand => ({
  type: 'CONSUME_ITEM',
  payload: { heroId: HERO, revision, key: POTION, amount },
});

describe('GRANT_ITEM / CONSUME_ITEM', () => {
  it('grants an item, bumps the revision and reports where it landed', () => {
    const { state, events } = run(world(emptyInventoryState(HERO)), grant(0, 2));
    expect(countItem(toAggregate(state.inventory!), POTION)).toBe(2);
    expect(state.inventory!.revision).toBe(1);
    expect(events.map((e) => e.type)).toEqual(['ITEM_GRANTED', 'INVENTORY_CHANGED']);
    expect(events[0].payload).toMatchObject({
      heroId: HERO,
      key: POTION,
      amount: 2,
      source: 'dev',
      placedAt: [{ container: 'bag', index: 0 }],
    });
  });

  it('gives new stacks deterministic ids from idSeq', () => {
    const inv = emptyInventoryState(HERO);
    inv.idSeq = 4;
    const { state } = run(world(inv), grant(0, 1, HEXOBJECT_KEYS.SWORD));
    expect(state.inventory!.bag[0]?.id).toBe(`${HERO}:4`);
    expect(state.inventory!.idSeq).toBe(5);
  });

  it('rejects a stale revision, a missing inventory and a refused grant without changes', () => {
    const inv = emptyInventoryState(HERO);
    const stale = run(world(inv), grant(3));
    expect(stale.events[0]).toMatchObject({
      type: 'ITEM_GRANT_REJECTED',
      payload: { reason: 'INVENTORY_STALE' },
    });
    expect(stale.state.inventory).toEqual(inv);

    const none = run(world(), grant(0));
    expect(none.events[0].payload).toMatchObject({ reason: 'NO_INVENTORY' });
    expect(none.state.inventory).toBeUndefined();

    const heavy = emptyInventoryState(HERO);
    heavy.capacityKg = 0.001;
    const refused = run(world(heavy), grant(0, 1, HEXOBJECT_KEYS.SWORD));
    expect(refused.events[0].payload).toMatchObject({ reason: 'TOO_HEAVY' });
    expect(refused.state.inventory).toEqual(heavy);
  });

  it('rejects the hand and unknown keys at the schema', () => {
    expect(() => run(world(emptyInventoryState(HERO)), grant(0, 1, 'hand'))).toThrow();
    expect(() => run(world(emptyInventoryState(HERO)), grant(0, 1, 'ghost'))).toThrow();
  });

  it('consumes, then refuses to overdraw', () => {
    const inv = emptyInventoryState(HERO);
    inv.bag[0] = mintItem(inv, POTION, 2);
    const first = run(world(inv), consume(0, 2));
    expect(first.state.inventory!.bag[0]).toBeNull();
    expect(first.events.map((e) => e.type)).toEqual(['ITEM_CONSUMED', 'INVENTORY_CHANGED']);
    const second = run(first.state, consume(1, 1));
    expect(second.events[0]).toMatchObject({
      type: 'ITEM_CONSUME_REJECTED',
      payload: { reason: 'NOT_ENOUGH' },
    });
    expect(second.state.inventory!.revision).toBe(1);
  });
});
